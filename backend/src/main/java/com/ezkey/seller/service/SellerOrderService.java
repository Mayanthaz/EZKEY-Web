package com.ezkey.seller.service;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Port of the order parts of {@code lib/seller/store.ts}, backed by {@code orders},
 * {@code escrow_transactions} and the {@code deliver_order} database function.
 *
 * <p>Responses keep the field names of the old {@code SellerOrder} type ({@code buyer_name},
 * {@code product_title}, {@code net_earnings}, {@code escrow_status}, ...).
 */
@Service
public class SellerOrderService {

  static final Set<String> ORDER_STATUSES =
      Set.of("pending", "paid", "processing", "delivered", "completed", "cancelled", "refunded",
          "disputed");
  /** {@code deliver_order} only accepts these. */
  static final Set<String> DELIVERABLE = Set.of("paid", "processing");

  private static final String ORDER_SELECT =
      "id,order_number,seller_id,buyer_id,listing_id,quantity,unit_price,total_price,platform_fee,"
          + "status,delivery_data,created_at,"
          + "listing:listings(title,delivery_type),buyer:profiles!buyer_id(username,display_name),"
          + "escrow:escrow_transactions(status)";

  private final SellerDataClient data;

  public SellerOrderService(SellerDataClient data) {
    this.data = data;
  }

  /** {@code getSellerOrders} (+ the route's optional status filter), newest first. */
  public List<Map<String, Object>> list(String sellerId, String statusFilter) {
    String query = "select=" + ORDER_SELECT + "&seller_id=eq." + sellerId + "&order=created_at.desc";
    if (statusFilter != null && !statusFilter.isBlank() && !"all".equals(statusFilter)) {
      if (!ORDER_STATUSES.contains(statusFilter)) {
        return List.of(); // the TypeScript filter simply matched nothing
      }
      query += "&status=eq." + statusFilter;
    }
    List<Map<String, Object>> out = new ArrayList<>();
    data.rows("orders", query).forEach(row -> out.add(toOrder(row)));
    return out;
  }

  /**
   * {@code fulfillSellerOrder}: delivers through {@code deliver_order}, run as the seller (it
   * checks ownership with {@code auth.uid()}, marks reserved keys sold and notifies the buyer).
   */
  public Map<String, Object> deliver(
      SellerUser seller, String orderId, List<String> keys, String note) {
    JsonNode order = owned(seller.id(), orderId);
    if (order == null) {
      throw SellerException.notFound("Order not found or unauthorized");
    }
    if (!DELIVERABLE.contains(Rows.text(order, "status"))) {
      throw new SellerException(409, "INVALID_STATE", "Order not in a deliverable state");
    }
    String deliveryType = Rows.text(order.path("listing"), "delivery_type", "manual");
    if ("instant".equals(deliveryType)) {
      // The vault delivers instant orders; a hand-typed key would bypass it and mark the
      // reserved vault keys sold. If the vault was short, add keys and it delivers by itself.
      throw new SellerException(409, "INSTANT_ORDER",
          "This order is delivered automatically from your key vault. Add keys to the listing's"
              + " vault and it will be delivered within a few minutes.");
    }
    int quantity = Math.max(1, Rows.integer(order, "quantity"));
    long realKeys = keys == null ? 0 : keys.stream().filter(k -> k != null && !k.isBlank()).count();
    if ("manual".equals(deliveryType) && realKeys < quantity) {
      throw SellerException.badRequest(
          "This order is for " + quantity + " item(s); enter " + quantity + " key(s) to deliver it.");
    }

    Map<String, Object> deliveryData = new LinkedHashMap<>();
    deliveryData.put("keys", keys);
    deliveryData.put("note", note == null || note.isBlank() ? "Dispatched by seller" : note);
    deliveryData.put("delivered_at", Instant.now().toString());

    Map<String, Object> args = new LinkedHashMap<>();
    args.put("p_order_id", orderId);
    args.put("p_delivery_data", deliveryData);
    data.rpcAsUser("deliver_order", args, seller.accessToken());

    String orderNumber = Rows.text(order, "order_number");
    Map<String, Object> notification = new LinkedHashMap<>();
    notification.put("user_id", seller.id());
    notification.put("type", "order");
    notification.put("title", "Order Fulfilled");
    notification.put("body", "You successfully delivered order " + orderNumber
        + ". Escrow is held awaiting buyer confirmation.");
    notification.put("link", "/dashboard/seller/orders");
    data.insert("notifications", notification);

    return toOrder(owned(seller.id(), orderId));
  }

  /** Orders used for balances and stats: status, totals and fee only. */
  JsonNode moneyRows(String sellerId) {
    return data.rows("orders",
        "select=status,total_price,platform_fee&seller_id=eq." + sellerId);
  }

  private JsonNode owned(String sellerId, String orderId) {
    if (!SellerDataClient.isUuid(orderId)) {
      return null;
    }
    return data.firstRow("orders",
        "select=" + ORDER_SELECT + "&id=eq." + orderId + "&seller_id=eq." + sellerId);
  }

  static BigDecimal netEarnings(JsonNode row) {
    return Rows.money(row, "total_price").subtract(Rows.money(row, "platform_fee"));
  }

  /** An order in the field names of the old {@code SellerOrder} type. */
  static Map<String, Object> toOrder(JsonNode row) {
    JsonNode buyer = Rows.embedded(row, "buyer");
    JsonNode listing = Rows.embedded(row, "listing");
    JsonNode escrow = Rows.embedded(row, "escrow");
    String buyerName = Rows.text(buyer, "display_name");
    if (buyerName == null || buyerName.isBlank()) buyerName = Rows.text(buyer, "username", "Buyer");

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("id", Rows.text(row, "id"));
    out.put("order_number", Rows.text(row, "order_number"));
    out.put("seller_id", Rows.text(row, "seller_id"));
    out.put("buyer_id", Rows.text(row, "buyer_id"));
    out.put("buyer_name", buyerName);
    out.put("listing_id", Rows.text(row, "listing_id"));
    out.put("product_title", Rows.text(listing, "title", "Listing"));
    out.put("quantity", Rows.integer(row, "quantity"));
    out.put("unit_price", Rows.money(row, "unit_price"));
    out.put("total_price", Rows.money(row, "total_price"));
    out.put("platform_fee", Rows.money(row, "platform_fee"));
    out.put("net_earnings", netEarnings(row));
    out.put("status", Rows.text(row, "status"));
    out.put("escrow_status", Rows.text(escrow, "status", "pending"));
    JsonNode delivery = row.get("delivery_data");
    out.put("delivery_data", delivery == null || delivery.isNull() ? null : delivery);
    out.put("created_at", Rows.text(row, "created_at"));
    return out;
  }
}
