package com.ezkey.delivery;

import com.ezkey.payment.BuyerAuthService;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.SellerRateLimiter;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * The signed-in buyer's orders and the keys / account details delivered to them.
 *
 * <p>Delivered items come from two places:
 *
 * <ul>
 *   <li>vault entries ({@code listing_keys}) sold to the buyer, decrypted here; this is how
 *       instant delivery hands them over;
 *   <li>what a seller typed when delivering by hand ({@code orders.delivery_data.keys}).
 * </ul>
 *
 * Every query is filtered by the buyer's id, so nobody can read another buyer's keys.
 */
@Service
public class BuyerOrderService {

  private static final Logger log = LoggerFactory.getLogger(BuyerOrderService.class);

  /** Orders whose items the buyer may see. */
  static final Set<String> DELIVERED_STATES = Set.of("delivered", "completed", "disputed");

  private static final String ORDER_SELECT =
      "id,order_number,status,quantity,total_price,created_at,updated_at,delivery_data,"
          + "listing:listings(title,slug,platform,thumbnail_url,delivery_type,currency),"
          + "seller:profiles!seller_id(username,display_name),"
          + "escrow:escrow_transactions(status)";

  private final SellerDataClient data;
  private final SellerRateLimiter rateLimiter;
  private final InstantDeliveryService delivery;

  public BuyerOrderService(
      SellerDataClient data, SellerRateLimiter rateLimiter, InstantDeliveryService delivery) {
    this.data = data;
    this.rateLimiter = rateLimiter;
    this.delivery = delivery;
  }

  /**
   * The buyer confirms they received a working key / account: runs {@code confirm_delivery} as the
   * buyer, which releases escrow to the seller and completes the order. Only a delivered order can
   * be confirmed (the database function itself would also accept an undelivered one). Confirming a
   * completed order again just returns it.
   */
  public Map<String, Object> confirmReceipt(BuyerAuthService.Buyer buyer, String orderId) {
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT_STATUS, buyer.id());
    String id = SellerDataClient.uuid(orderId);
    JsonNode order = ownOrder(buyer, id);
    String status = Rows.text(order, "status");
    if ("completed".equals(status)) {
      return summary(order);
    }
    if (!"delivered".equals(status)) {
      throw new SellerException(409, "INVALID_STATE", "disputed".equals(status)
          ? "This order is in dispute and cannot be confirmed."
          : "You can confirm receipt once the order has been delivered.");
    }
    data.rpcAsUser("confirm_delivery", Map.of("p_order_id", id), buyer.accessToken());
    log.info("Buyer {} confirmed receipt of order {}", buyer.id(), id);
    return summary(ownOrder(buyer, id));
  }

  private JsonNode ownOrder(BuyerAuthService.Buyer buyer, String id) {
    JsonNode order = data.firstRow("orders",
        "select=" + ORDER_SELECT + "&id=eq." + id + "&buyer_id=eq." + buyer.id());
    if (order == null) {
      throw SellerException.notFound("Order not found");
    }
    return order;
  }

  /** All the buyer's orders, newest first. Contains no keys. */
  public List<Map<String, Object>> orders(BuyerAuthService.Buyer buyer) {
    rateLimiter.check(SellerRateLimiter.Limit.BUYER_ORDERS, buyer.id());
    JsonNode rows = data.rows("orders",
        "select=" + ORDER_SELECT + "&buyer_id=eq." + buyer.id()
            + "&order=created_at.desc&limit=200");
    List<Map<String, Object>> out = new ArrayList<>();
    rows.forEach(row -> out.add(summary(row)));
    return out;
  }

  /**
   * Delivered items, grouped by order, newest first. With {@code orderId}, only that order (404 if
   * it is not the buyer's).
   */
  public List<Map<String, Object>> keys(BuyerAuthService.Buyer buyer, String orderId) {
    rateLimiter.check(SellerRateLimiter.Limit.BUYER_ORDERS, buyer.id());
    String orderFilter = "";
    if (orderId != null) {
      String id = SellerDataClient.uuid(orderId);
      JsonNode own = data.firstRow("orders", "select=id&id=eq." + id + "&buyer_id=eq." + buyer.id());
      if (own == null) {
        throw SellerException.notFound("Order not found");
      }
      orderFilter = "&id=eq." + id;
    }

    JsonNode orders = data.rows("orders",
        "select=" + ORDER_SELECT + "&buyer_id=eq." + buyer.id()
            + "&status=in.(delivered,completed,disputed)" + orderFilter
            + "&order=created_at.desc&limit=200");
    if (orders.isEmpty()) {
      return List.of();
    }

    // Vault entries sold to this buyer, by order.
    Map<String, List<JsonNode>> vaultByOrder = new LinkedHashMap<>();
    JsonNode vault = data.rows("listing_keys",
        "select=id,listing_id,order_id,encrypted_key,sold_at&buyer_id=eq." + buyer.id()
            + "&status=eq.sold" + (orderId == null ? "" : "&order_id=eq."
            + SellerDataClient.uuid(orderId))
            + "&order=created_at.asc,id.asc&limit=1000");
    vault.forEach(k -> vaultByOrder
        .computeIfAbsent(Rows.text(k, "order_id"), x -> new ArrayList<>()).add(k));

    List<Map<String, Object>> out = new ArrayList<>();
    int itemCount = 0;
    for (JsonNode order : orders) {
      List<Map<String, Object>> items = new ArrayList<>();
      for (JsonNode k : vaultByOrder.getOrDefault(Rows.text(order, "id"), List.of())) {
        items.add(vaultItem(k));
      }
      JsonNode dd = order.get("delivery_data");
      if (dd != null && dd.isObject() && !"instant".equals(Rows.text(dd, "method"))) {
        int i = 0;
        for (String typed : Rows.strings(dd, "keys")) {
          Map<String, Object> item = new LinkedHashMap<>();
          item.put("id", Rows.text(order, "id") + ":" + i++);
          item.put("value", typed);
          item.put("source", "seller");
          items.add(item);
        }
      }
      itemCount += items.size();

      Map<String, Object> entry = summary(order);
      String note = dd == null ? null : Rows.text(dd, "note");
      entry.put("delivery_note", note);
      entry.put("delivered_at", dd == null ? null : Rows.text(dd, "delivered_at"));
      entry.put("items", items);
      out.add(entry);
    }
    log.info("Buyer {} read {} delivered item(s) from {} order(s)", buyer.id(), itemCount,
        out.size());
    return out;
  }

  private Map<String, Object> vaultItem(JsonNode k) {
    Map<String, Object> item = new LinkedHashMap<>();
    item.put("id", Rows.text(k, "id"));
    item.put("source", "vault");
    try {
      item.put("value", delivery.readKey(Rows.text(k, "listing_id"), Rows.text(k, "encrypted_key")));
    } catch (RuntimeException e) {
      // Shown as "contact support" instead of failing the whole vault.
      log.error("Delivered vault entry {} could not be decrypted", Rows.text(k, "id"));
      item.put("value", null);
      item.put("error", "This item could not be read. Please contact support.");
    }
    return item;
  }

  /** An order without any secret. */
  private static Map<String, Object> summary(JsonNode row) {
    JsonNode listing = Rows.embedded(row, "listing");
    JsonNode seller = Rows.embedded(row, "seller");
    JsonNode escrow = Rows.embedded(row, "escrow");
    String sellerName = Rows.text(seller, "display_name");
    if (sellerName == null || sellerName.isBlank()) {
      sellerName = Rows.text(seller, "username", "Seller");
    }
    String status = Rows.text(row, "status");

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("id", Rows.text(row, "id"));
    out.put("order_number", Rows.text(row, "order_number"));
    out.put("status", status);
    out.put("escrow_status", Rows.text(escrow, "status"));
    out.put("quantity", Rows.integer(row, "quantity"));
    out.put("total_price", Rows.money(row, "total_price"));
    out.put("currency", Rows.text(listing, "currency", "USD"));
    out.put("title", Rows.text(listing, "title", "Listing"));
    out.put("slug", Rows.text(listing, "slug"));
    out.put("platform", Rows.text(listing, "platform"));
    out.put("thumbnail_url", Rows.text(listing, "thumbnail_url"));
    out.put("delivery_type", Rows.text(listing, "delivery_type"));
    out.put("seller", sellerName);
    out.put("delivered", DELIVERED_STATES.contains(status));
    out.put("created_at", Rows.text(row, "created_at"));
    return out;
  }
}
