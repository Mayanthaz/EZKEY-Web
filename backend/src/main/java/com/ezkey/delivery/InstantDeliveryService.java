package com.ezkey.delivery;

import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.ezkey.seller.service.SellerListingService;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Delivers a paid "instant" order from the seller's encrypted key vault, with no seller action.
 *
 * <ol>
 *   <li>{@code claim_order_keys} reserves the vault entries for the order and returns them
 *       encrypted.
 *   <li>Each one is decrypted here, so an entry that cannot be read is never handed out.
 *   <li>{@code complete_instant_delivery} marks exactly those entries sold to the buyer and the
 *       order delivered, in one database transaction.
 * </ol>
 *
 * The plain key is not stored in the order: the buyer reads it through {@link BuyerOrderService}.
 * Safe to call any number of times, concurrently too: only one call can move the order from paid
 * to delivered.
 */
@Service
public class InstantDeliveryService {

  private static final Logger log = LoggerFactory.getLogger(InstantDeliveryService.class);

  /** Result of {@link #deliver}. */
  public enum Outcome {
    /** Delivered now. */
    DELIVERED,
    /** Not an instant listing: the seller delivers it by hand. */
    NOT_INSTANT,
    /** Not paid, or already delivered (by an earlier call or by the seller). */
    NOT_DELIVERABLE,
    /** The vault does not hold enough entries; retried by {@link InstantDeliveryJob}. */
    WAITING_FOR_KEYS,
    /** Something went wrong (database, decryption); retried by {@link InstantDeliveryJob}. */
    FAILED
  }

  private final SellerDataClient data;
  private final KeyEncryptionService crypto;

  public InstantDeliveryService(SellerDataClient data, KeyEncryptionService crypto) {
    this.data = data;
    this.crypto = crypto;
  }

  /** Never throws: a failed attempt is logged and left for the retry job. */
  public Outcome deliver(String orderId) {
    if (!SellerDataClient.isUuid(orderId)) {
      return Outcome.NOT_DELIVERABLE;
    }
    try {
      return attempt(SellerDataClient.uuid(orderId));
    } catch (RuntimeException e) {
      log.error("Instant delivery of order {} failed: {}", orderId, e.getMessage());
      return Outcome.FAILED;
    }
  }

  private Outcome attempt(String orderId) {
    JsonNode claim = data.rpcAsService("claim_order_keys", Map.of("p_order_id", orderId));
    String state = Rows.text(claim, "state", "");
    switch (state) {
      case "ready" -> { /* continue below */ }
      case "not_instant" -> {
        return Outcome.NOT_INSTANT;
      }
      case "insufficient_keys" -> {
        log.warn("Order {} is paid but the seller's vault has too few keys ({} needed)",
            orderId, Rows.integer(claim, "quantity"));
        return Outcome.WAITING_FOR_KEYS;
      }
      default -> {
        return Outcome.NOT_DELIVERABLE;
      }
    }

    int quantity = Rows.integer(claim, "quantity");
    JsonNode keys = claim.path("keys");
    if (!keys.isArray() || keys.size() != quantity || quantity <= 0) {
      log.error("claim_order_keys returned {} key(s) for order {} (quantity {})",
          keys.size(), orderId, quantity);
      return Outcome.FAILED;
    }

    List<String> keyIds = new ArrayList<>();
    List<String> masked = new ArrayList<>();
    for (JsonNode key : keys) {
      String id = Rows.text(key, "id");
      // Throws (and nothing is delivered) if an entry cannot be decrypted.
      String plain = readKey(Rows.text(key, "listing_id"), Rows.text(key, "encrypted_key"));
      if (id == null || plain.isBlank()) {
        log.error("Vault entry {} for order {} is empty or unreadable", id, orderId);
        return Outcome.FAILED;
      }
      keyIds.add(id);
      masked.add(SellerListingService.maskKey(plain));
    }

    Map<String, Object> deliveryData = new LinkedHashMap<>();
    deliveryData.put("method", "instant");
    deliveryData.put("vault_key_ids", keyIds);
    // Masked only: lets the seller see what was sent without storing the secret again.
    deliveryData.put("masked_keys", masked);
    deliveryData.put("note", "Delivered instantly from the seller's key vault");
    deliveryData.put("delivered_at", Instant.now().toString());

    Map<String, Object> args = new LinkedHashMap<>();
    args.put("p_order_id", orderId);
    args.put("p_key_ids", keyIds);
    args.put("p_delivery_data", deliveryData);
    JsonNode done = data.rpcAsService("complete_instant_delivery", args);
    if (done != null && done.asBoolean(false)) {
      log.info("Order {} delivered instantly ({} key(s))", orderId, quantity);
      return Outcome.DELIVERED;
    }
    return Outcome.NOT_DELIVERABLE;
  }

  /**
   * Decrypts a vault entry. Entries stored before encryption existed (plain text) are read as-is.
   * Throws when an encrypted entry cannot be decrypted.
   */
  public String readKey(String listingId, String stored) {
    if (stored == null) {
      return "";
    }
    if (!KeyEncryptionService.isEncrypted(stored)) {
      return stored;
    }
    if (listingId == null) {
      throw SellerException.serverError("Could not read the stored data.");
    }
    return crypto.decrypt(stored, SellerListingService.keyContext(listingId));
  }
}
