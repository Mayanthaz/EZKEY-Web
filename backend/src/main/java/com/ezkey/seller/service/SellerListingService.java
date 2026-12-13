package com.ezkey.seller.service;

import static com.ezkey.seller.data.SellerDataClient.enc;

import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.dto.CreateListingRequest;
import com.ezkey.seller.dto.UpdateListingRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.fasterxml.jackson.databind.JsonNode;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Port of the listing and key-vault parts of {@code lib/seller/store.ts}, backed by the
 * {@code listings}, {@code categories} and {@code listing_keys} tables instead of server memory.
 *
 * <p>Every query is filtered by the signed-in seller's id, so a seller can only see and change
 * their own listings and keys. Responses keep the field names of the old {@code SellerListing}.
 *
 * <p>Game keys are stored encrypted ({@link KeyEncryptionService}, context
 * {@code listing_key:<listing id>}) and are only ever returned masked.
 */
@Service
public class SellerListingService {

  private static final Logger log = LoggerFactory.getLogger(SellerListingService.class);

  static final String LISTING_SELECT =
      "id,seller_id,title,slug,description,short_description,price,original_price,platform,"
          + "delivery_type,status,images,thumbnail_url,stock_count,sold_count,view_count,"
          + "created_at,updated_at,category:categories(slug,name)";
  private static final String SLUG_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";

  private final SellerDataClient data;
  private final KeyEncryptionService crypto;
  private final SecureRandom random = new SecureRandom();

  public SellerListingService(SellerDataClient data, KeyEncryptionService crypto) {
    this.data = data;
    this.crypto = crypto;
  }

  // ================================================================ listings

  /** {@code getSellerListings}: the seller's listings except removed ones, newest first. */
  public List<Map<String, Object>> list(String sellerId) {
    JsonNode rows =
        data.rows("listings",
            "select=" + LISTING_SELECT + "&seller_id=eq." + sellerId
                + "&status=neq.removed&order=created_at.desc");
    List<Map<String, Object>> out = new ArrayList<>();
    rows.forEach(row -> out.add(toListing(row)));
    return out;
  }

  /** {@code getListingById}: {@code null} when missing, removed, or another seller's. */
  public Map<String, Object> get(String sellerId, String listingId) {
    JsonNode row = ownedRow(sellerId, listingId, true);
    return row == null ? null : toListing(row);
  }

  /** {@code createSellerListing}. */
  public Map<String, Object> create(String sellerId, CreateListingRequest input) {
    List<String> initialKeys = input.initialKeys() == null ? List.of() : input.initialKeys();
    if (!initialKeys.isEmpty()) {
      crypto.requireConfigured(); // fail before touching the database
    }
    JsonNode category = requireCategory(input.categorySlug());

    Map<String, Object> row = new LinkedHashMap<>();
    row.put("seller_id", sellerId);
    row.put("category_id", Rows.text(category, "id"));
    row.put("title", input.title());
    row.put("slug", slugFor(input.title()));
    row.put("description", input.description());
    row.put("short_description",
        input.shortDescription() == null ? "" : input.shortDescription());
    row.put("price", input.price());
    row.put("original_price", input.originalPrice());
    row.put("platform", input.platform());
    row.put("region", input.region());
    row.put("delivery_type", input.deliveryType());
    row.put("status", "active");
    row.put("images", input.images());
    row.put("thumbnail_url", input.images().isEmpty() ? "" : input.images().get(0));
    // Same rule as the TypeScript: one unit of stock when no keys are given.
    row.put("stock_count", initialKeys.isEmpty() ? 1 : initialKeys.size());
    row.put("sold_count", 0);

    JsonNode inserted = data.insert("listings", row);
    if (!inserted.isArray() || inserted.isEmpty()) {
      throw SellerException.serverError("Failed to create listing");
    }
    String listingId = Rows.text(inserted.get(0), "id");

    if (!initialKeys.isEmpty()) {
      try {
        insertKeys(listingId, initialKeys);
      } catch (RuntimeException e) {
        // Do not leave a listing whose stock has no keys behind.
        data.delete("listings", "id=eq." + listingId + "&seller_id=eq." + sellerId);
        throw e;
      }
    }
    return get(sellerId, listingId);
  }

  /** {@code updateSellerListing}: {@code null} when missing, removed, or another seller's. */
  public Map<String, Object> update(String sellerId, String listingId, UpdateListingRequest input) {
    if (ownedRow(sellerId, listingId, true) == null) {
      return null;
    }
    Map<String, Object> patch = new LinkedHashMap<>();
    if (input.getTitle() != null) patch.put("title", input.getTitle());
    if (input.getDescription() != null) patch.put("description", input.getDescription());
    if (input.getShortDescription() != null) patch.put("short_description", input.getShortDescription());
    if (input.getPrice() != null) patch.put("price", input.getPrice());
    if (input.isOriginalPriceProvided()) patch.put("original_price", input.getOriginalPrice());
    if (input.getPlatform() != null) patch.put("platform", input.getPlatform());
    if (input.getRegion() != null) patch.put("region", input.getRegion());
    if (input.getCategorySlug() != null) {
      patch.put("category_id", Rows.text(requireCategory(input.getCategorySlug()), "id"));
    }
    if (input.getDeliveryType() != null) patch.put("delivery_type", input.getDeliveryType());
    if (input.getStatus() != null) patch.put("status", input.getStatus());
    if (input.getImages() != null) {
      patch.put("images", input.getImages());
      if (!input.getImages().isEmpty()) patch.put("thumbnail_url", input.getImages().get(0));
    }
    patch.put("updated_at", Instant.now().toString());

    JsonNode updated =
        data.patch("listings",
            "id=eq." + listingId + "&seller_id=eq." + sellerId + "&status=neq.removed", patch);
    if (!updated.isArray() || updated.isEmpty()) {
      return null;
    }
    return get(sellerId, listingId);
  }

  /** {@code deleteSellerListing}: soft delete (status {@code removed}). */
  public boolean delete(String sellerId, String listingId) {
    if (!SellerDataClient.isUuid(listingId)) {
      return false;
    }
    JsonNode updated =
        data.patch("listings", "id=eq." + listingId + "&seller_id=eq." + sellerId,
            Map.of("status", "removed", "updated_at", Instant.now().toString()));
    return updated.isArray() && !updated.isEmpty();
  }

  // ================================================================ key vault

  /** {@code getListingKeys} + masking from the keys route. Empty when not the seller's listing. */
  public Map<String, Object> keySummary(String sellerId, String listingId) {
    List<Map<String, Object>> masked = new ArrayList<>();
    int available = 0;
    int sold = 0;
    if (ownedRow(sellerId, listingId, false) != null) {
      JsonNode keys =
          data.rows("listing_keys",
              "select=id,encrypted_key,status,created_at&listing_id=eq." + listingId
                  + "&order=created_at.asc");
      for (JsonNode key : keys) {
        String status = Rows.text(key, "status");
        if ("available".equals(status)) available++;
        if ("sold".equals(status)) sold++;
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", Rows.text(key, "id"));
        item.put("masked_code", maskKey(readKey(listingId, Rows.text(key, "encrypted_key"))));
        item.put("status", status);
        item.put("created_at", Rows.text(key, "created_at"));
        masked.add(item);
      }
    }
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("total", masked.size());
    out.put("available", available);
    out.put("sold", sold);
    out.put("keys", masked);
    return out;
  }

  /** {@code addListingKeys}: stores keys encrypted and sets stock to the available key count. */
  public Map<String, Object> addKeys(String sellerId, String listingId, List<String> rawKeys) {
    JsonNode listing = ownedRow(sellerId, listingId, false);
    if (listing == null) {
      throw SellerException.notFound("Listing not found or access denied");
    }
    List<String> clean = new ArrayList<>();
    for (String k : rawKeys) {
      if (k != null && !k.trim().isEmpty()) clean.add(k.trim());
    }
    insertKeys(listingId, clean);

    JsonNode available =
        data.rows("listing_keys",
            "select=id&listing_id=eq." + listingId + "&status=eq.available");
    int newStock = available.size();
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("stock_count", newStock);
    if ("sold_out".equals(Rows.text(listing, "status")) && newStock > 0) {
      patch.put("status", "active");
    }
    patch.put("updated_at", Instant.now().toString());
    data.patch("listings", "id=eq." + listingId + "&seller_id=eq." + sellerId, patch);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("addedCount", clean.size());
    out.put("newStock", newStock);
    return out;
  }

  // ================================================================ helpers

  private void insertKeys(String listingId, List<String> keys) {
    if (keys.isEmpty()) return;
    List<Map<String, Object>> rows = new ArrayList<>();
    for (String key : keys) {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("listing_id", listingId);
      row.put("encrypted_key", crypto.encrypt(key, keyContext(listingId)));
      row.put("status", "available");
      rows.add(row);
    }
    data.insert("listing_keys", rows);
  }

  public static String keyContext(String listingId) {
    return "listing_key:" + listingId;
  }

  /** Decrypts a stored key; rows written before encryption (plain text) are read as-is. */
  private String readKey(String listingId, String stored) {
    if (stored == null) return "";
    if (!KeyEncryptionService.isEncrypted(stored)) return stored;
    try {
      return crypto.decrypt(stored, keyContext(listingId));
    } catch (SellerException e) {
      log.error("Stored key for listing {} could not be decrypted", listingId);
      return "";
    }
  }

  /** Same mask as the keys route: {@code ABCD-••••-••••-WXYZ}, short keys fully hidden. */
  public static String maskKey(String key) {
    if (key.length() > 8) {
      return key.substring(0, 4) + "-••••-••••-" + key.substring(key.length() - 4);
    }
    return "••••-••••";
  }

  /** The listing row if it belongs to the seller (optionally excluding removed ones). */
  private JsonNode ownedRow(String sellerId, String listingId, boolean excludeRemoved) {
    if (!SellerDataClient.isUuid(listingId)) {
      return null;
    }
    return data.firstRow("listings",
        "select=" + LISTING_SELECT + "&id=eq." + listingId + "&seller_id=eq." + sellerId
            + (excludeRemoved ? "&status=neq.removed" : ""));
  }

  private JsonNode requireCategory(String slug) {
    JsonNode category =
        data.firstRow("categories", "select=id,slug,name&is_active=eq.true&slug=eq." + enc(slug));
    if (category == null) {
      throw new SellerException(400, "VALIDATION_ERROR", "Validation failed",
          Map.of("category_slug", List.of("Please select a category")));
    }
    return category;
  }

  /** Same shape as the TypeScript slug: {@code my-title-x7k2}. */
  String slugFor(String title) {
    String base = title.toLowerCase(Locale.ROOT)
        .replaceAll("[^a-z0-9]+", "-")
        .replaceAll("(^-|-$)+", "");
    StringBuilder suffix = new StringBuilder(4);
    for (int i = 0; i < 4; i++) {
      suffix.append(SLUG_CHARS.charAt(random.nextInt(SLUG_CHARS.length())));
    }
    return base + "-" + suffix;
  }

  /** A listing in the field names of the old {@code SellerListing} type. */
  static Map<String, Object> toListing(JsonNode row) {
    JsonNode category = Rows.embedded(row, "category");
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("id", Rows.text(row, "id"));
    out.put("seller_id", Rows.text(row, "seller_id"));
    out.put("title", Rows.text(row, "title"));
    out.put("slug", Rows.text(row, "slug"));
    out.put("description", Rows.text(row, "description"));
    out.put("short_description", Rows.text(row, "short_description", ""));
    out.put("price", Rows.money(row, "price"));
    out.put("original_price", Rows.moneyOrNull(row, "original_price"));
    out.put("platform", Rows.text(row, "platform"));
    out.put("category_slug", Rows.text(category, "slug", ""));
    out.put("category_name", Rows.text(category, "name", "Digital Keys"));
    out.put("delivery_type", Rows.text(row, "delivery_type"));
    out.put("status", Rows.text(row, "status"));
    out.put("images", Rows.strings(row, "images"));
    out.put("thumbnail_url", Rows.text(row, "thumbnail_url", ""));
    out.put("stock_count", Rows.integer(row, "stock_count"));
    out.put("sold_count", Rows.integer(row, "sold_count"));
    out.put("views", Rows.integer(row, "view_count"));
    out.put("created_at", Rows.text(row, "created_at"));
    out.put("updated_at", Rows.text(row, "updated_at"));
    return out;
  }
}
