package com.ezkey.payment;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.SellerRateLimiter;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Buyer side of a PayHere payment:
 *
 * <ol>
 *   <li>{@link #start}: creates the order with {@code place_order} (as the buyer, so the database
 *       checks stock, status and "not your own listing"), records a pending payment and returns
 *       the signed form the browser posts to PayHere.
 *   <li>{@link #status}: the buyer's own order and payment state, for the return page.
 *   <li>{@link #cancel}: the buyer gave up at PayHere; release the stock.
 * </ol>
 *
 * An order only becomes paid through {@link PayHereNotifyService} or the Retrieval API check in
 * {@link PaymentSettlementService}; nothing the browser sends can mark it paid.
 */
@Service
public class CheckoutService {

  private static final Logger log = LoggerFactory.getLogger(CheckoutService.class);

  private final AppProperties props;
  private final SellerDataClient data;
  private final SellerRateLimiter rateLimiter;
  private final PaymentSettlementService settlement;
  private final PayHereApiClient payhereApi;
  private final BillingDetailsStore billing;

  public CheckoutService(
      AppProperties props,
      SellerDataClient data,
      SellerRateLimiter rateLimiter,
      PaymentSettlementService settlement,
      PayHereApiClient payhereApi,
      BillingDetailsStore billing) {
    this.props = props;
    this.data = data;
    this.rateLimiter = rateLimiter;
    this.settlement = settlement;
    this.payhereApi = payhereApi;
    this.billing = billing;
  }

  // ------------------------------------------------------------------ start

  public Map<String, Object> start(BuyerAuthService.Buyer buyer, CheckoutRequest req) {
    AppProperties.PayHere ph = props.getPayhere();
    requireConfigured(ph);
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT, buyer.id());

    if (buyer.email() == null || !buyer.email().contains("@")) {
      throw SellerException.badRequest("Your account needs a verified e-mail address to pay.");
    }

    String listingId = SellerDataClient.uuid(req.listingId());
    JsonNode listing =
        data.firstRow(
            "listings",
            "select=id,seller_id,title,price,currency,status,stock_count&id=eq." + listingId);
    if (listing == null || !"active".equals(Rows.text(listing, "status"))) {
      throw SellerException.notFound("This listing is not available.");
    }
    if (buyer.id().equals(Rows.text(listing, "seller_id"))) {
      throw SellerException.badRequest("You cannot buy your own listing.");
    }
    if (Rows.integer(listing, "stock_count") < req.quantity()) {
      throw new SellerException(409, "OUT_OF_STOCK", "Not enough stock for this quantity.");
    }
    String currency = Rows.text(listing, "currency", "USD").toUpperCase(Locale.ROOT);
    if (!ph.allowedCurrenciesList().contains(currency)) {
      throw new SellerException(
          400, "CURRENCY_NOT_SUPPORTED", "This listing's currency cannot be paid with PayHere.");
    }

    JsonNode pending = data.rows("orders",
        "select=id&buyer_id=eq." + buyer.id() + "&status=eq.pending&limit="
            + (ph.getMaxPendingOrdersPerBuyer() + 1));
    if (pending.size() >= ph.getMaxPendingOrdersPerBuyer()) {
      throw new SellerException(429, "TOO_MANY_UNPAID_ORDERS",
          "You have unpaid orders. Complete or cancel them before starting a new one.");
    }

    // The database function checks everything again under a row lock and reserves the stock.
    Map<String, Object> args = new LinkedHashMap<>();
    args.put("p_listing_id", listingId);
    args.put("p_quantity", req.quantity());
    args.put("p_payment_method", "payhere");
    JsonNode placed = data.rpcAsUser("place_order", args, buyer.accessToken());
    String orderId = SellerDataClient.uuid(placed.path("order_id").asText(null));

    // Amount comes from the stored order, never from the request.
    JsonNode order = settlement.order(orderId);
    if (order == null || !buyer.id().equals(Rows.text(order, "buyer_id"))) {
      throw SellerException.serverError("Order could not be created.");
    }
    BigDecimal amount = Rows.money(order, "total_price");
    if (amount.signum() <= 0) {
      settlement.cancelUnpaid(orderId, "Invalid order amount", "failed");
      throw SellerException.serverError("Order could not be created.");
    }

    Map<String, Object> payment = new LinkedHashMap<>();
    payment.put("order_id", orderId);
    payment.put("amount", PayHereSigner.formatAmount(amount));
    payment.put("currency", currency);
    payment.put("payment_method", "payhere");
    payment.put("gateway", "payhere");
    payment.put("status", "pending");
    try {
      data.insert("payments", payment);
    } catch (RuntimeException e) {
      settlement.cancelUnpaid(orderId, "Checkout could not be started", "failed");
      throw e;
    }

    String site = siteUrl();
    Map<String, String> fields = new LinkedHashMap<>();
    fields.put("merchant_id", ph.getMerchantId());
    fields.put("return_url", site + "/payment/return?order_id=" + orderId);
    fields.put("cancel_url", site + "/payment/cancel?order_id=" + orderId);
    fields.put("notify_url", notifyUrl());
    fields.put("order_id", orderId);
    fields.put("items", itemsLabel(Rows.text(listing, "title"), Rows.text(order, "order_number")));
    fields.put("currency", currency);
    fields.put("amount", PayHereSigner.formatAmount(amount));
    fields.put("first_name", req.firstName().trim());
    fields.put("last_name", req.lastName().trim());
    fields.put("email", buyer.email());
    fields.put("phone", req.phone().replace(" ", ""));
    fields.put("address", req.address().trim());
    fields.put("city", req.city().trim());
    fields.put("country", req.country().trim());
    fields.put("hash", PayHereSigner.checkoutHash(
        ph.getMerchantId(), orderId, amount, currency, ph.getMerchantSecret()));

    log.info("PayHere checkout started: order {} buyer {} amount {} {}",
        orderId, buyer.id(), PayHereSigner.formatAmount(amount), currency);
    billing.save(buyer.id(), req);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("order_id", orderId);
    out.put("order_number", Rows.text(order, "order_number"));
    out.put("action", ph.checkoutUrl());
    out.put("fields", fields);
    return out;
  }

  // ------------------------------------------------------------------ pay from balance

  /**
   * Pays from the buyer's EZKEY balance. {@code place_order} (run as the buyer) checks stock and
   * the balance and deducts it under row locks, so the order is paid when it returns; this then
   * records the payment and delivers an instant listing straight away. No gateway is involved.
   */
  public Map<String, Object> payWithBalance(
      BuyerAuthService.Buyer buyer, BalanceCheckoutRequest req) {
    String key = req.idempotencyKey() == null ? null : buyer.id() + ":" + req.idempotencyKey();
    if (key != null) {
      expireIdempotency();
      Map<String, Object> earlier = balanceResults.get(key);
      if (earlier != null) {
        return earlier; // a retry of a checkout that already went through
      }
    }
    synchronized (balanceLocks.computeIfAbsent(buyer.id(), k -> new Object())) {
      if (key != null && balanceResults.containsKey(key)) {
        return balanceResults.get(key);
      }
      Map<String, Object> result = payWithBalanceOnce(buyer, req);
      if (key != null) {
        result.put("_at", System.currentTimeMillis());
        balanceResults.put(key, result);
      }
      return result;
    }
  }

  private final java.util.concurrent.ConcurrentHashMap<String, Map<String, Object>> balanceResults =
      new java.util.concurrent.ConcurrentHashMap<>();
  private final java.util.concurrent.ConcurrentHashMap<String, Object> balanceLocks =
      new java.util.concurrent.ConcurrentHashMap<>();

  private void expireIdempotency() {
    long cutoff = System.currentTimeMillis() - Duration.ofMinutes(30).toMillis();
    balanceResults.values().removeIf(r -> r.get("_at") instanceof Long at && at < cutoff);
    if (balanceLocks.size() > 10_000) {
      balanceLocks.clear();
    }
  }

  private Map<String, Object> payWithBalanceOnce(
      BuyerAuthService.Buyer buyer, BalanceCheckoutRequest req) {
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT, buyer.id());

    String listingId = SellerDataClient.uuid(req.listingId());
    JsonNode listing = data.firstRow(
        "listings", "select=id,seller_id,currency,status&id=eq." + listingId);
    if (listing == null || !"active".equals(Rows.text(listing, "status"))) {
      throw SellerException.notFound("This listing is not available.");
    }
    String currency = Rows.text(listing, "currency", "USD").toUpperCase(Locale.ROOT);
    if (!"USD".equals(currency)) {
      throw new SellerException(400, "CURRENCY_NOT_SUPPORTED",
          "Your balance is in USD; pay for this listing with PayHere instead.");
    }

    Map<String, Object> args = new LinkedHashMap<>();
    args.put("p_listing_id", listingId);
    args.put("p_quantity", req.quantity());
    args.put("p_payment_method", "balance");
    JsonNode placed = data.rpcAsUser("place_order", args, buyer.accessToken());
    String orderId = SellerDataClient.uuid(placed.path("order_id").asText(null));

    JsonNode order = settlement.order(orderId);
    if (order == null || !buyer.id().equals(Rows.text(order, "buyer_id"))) {
      throw SellerException.serverError("Order could not be created.");
    }
    BigDecimal amount = Rows.money(order, "total_price");
    boolean delivered = settlement.settleBalanceOrder(orderId, amount, currency);

    log.info("Balance checkout: order {} buyer {} amount {} {} delivered={}",
        orderId, buyer.id(), PayHereSigner.formatAmount(amount), currency, delivered);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("order_id", orderId);
    out.put("order_number", Rows.text(order, "order_number"));
    out.put("total_price", amount);
    out.put("delivered", delivered);
    return out;
  }

  // ------------------------------------------------------------------ status / cancel

  public Map<String, Object> status(BuyerAuthService.Buyer buyer, String orderId) {
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT_STATUS, buyer.id());
    JsonNode order = ownOrder(buyer, orderId);
    JsonNode payment = settlement.payherePayment(Rows.text(order, "id"));

    // The notification may be late (or, during local testing, unable to reach us at all): if the
    // Retrieval API is configured, ask PayHere directly.
    if (payment != null && "pending".equals(Rows.text(order, "status"))
        && "pending".equals(Rows.text(payment, "status")) && payhereApi.isEnabled()) {
      Optional<Boolean> settled = settlement.reconcileWithPayHere(order, payment);
      if (settled.orElse(false)) {
        order = settlement.order(Rows.text(order, "id"));
        payment = settlement.payherePayment(Rows.text(order, "id"));
      }
    }
    return view(order, payment);
  }

  public Map<String, Object> cancel(BuyerAuthService.Buyer buyer, String orderId) {
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT_STATUS, buyer.id());
    JsonNode order = ownOrder(buyer, orderId);
    JsonNode payment = settlement.payherePayment(Rows.text(order, "id"));
    if (!"pending".equals(Rows.text(order, "status")) || payment == null
        || !"pending".equals(Rows.text(payment, "status"))) {
      return view(order, payment);
    }
    // Do not cancel something PayHere already took money for.
    if (payhereApi.isEnabled()) {
      Optional<Boolean> settled = settlement.reconcileWithPayHere(order, payment);
      if (settled.isEmpty()) {
        throw new SellerException(503, "TRY_AGAIN",
            "Could not check the payment with PayHere. Please try again shortly.");
      }
      if (settled.get()) {
        return view(settlement.order(orderId), settlement.payherePayment(orderId));
      }
    }
    settlement.cancelUnpaid(Rows.text(order, "id"), "Buyer cancelled the payment", "cancelled");
    return view(settlement.order(orderId), settlement.payherePayment(orderId));
  }

  private JsonNode ownOrder(BuyerAuthService.Buyer buyer, String orderId) {
    String id = SellerDataClient.uuid(orderId);
    JsonNode order = data.firstRow("orders",
        PaymentSettlementService.ORDER_SELECT + "&id=eq." + id + "&buyer_id=eq." + buyer.id());
    if (order == null) {
      // Same answer for "does not exist" and "not yours".
      throw SellerException.notFound("Order not found");
    }
    return order;
  }

  private Map<String, Object> view(JsonNode order, JsonNode payment) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("order_id", Rows.text(order, "id"));
    out.put("order_number", Rows.text(order, "order_number"));
    out.put("order_status", Rows.text(order, "status"));
    out.put("total_price", Rows.money(order, "total_price"));
    out.put("payment_status", payment == null ? null : Rows.text(payment, "status"));
    out.put("currency", payment == null ? null : Rows.text(payment, "currency"));
    out.put("paid", PaymentSettlementService.isPaidState(Rows.text(order, "status")));
    out.put("expires_at", Instant.parse(normalizeTimestamp(Rows.text(order, "created_at")))
        .plus(Duration.ofMinutes(props.getPayhere().getOrderExpiryMinutes())).toString());
    return out;
  }

  // ------------------------------------------------------------------ helpers

  void requireConfigured(AppProperties.PayHere ph) {
    if (!ph.isConfigured()) {
      throw new SellerException(503, "PAYMENTS_NOT_CONFIGURED",
          "Payments are not available right now.");
    }
    if (ph.isLive() && (!notifyUrl().startsWith("https://") || !siteUrl().startsWith("https://"))) {
      log.error("PayHere live mode needs https NEXT_PUBLIC_SITE_URL and PAYHERE_NOTIFY_URL");
      throw new SellerException(503, "PAYMENTS_NOT_CONFIGURED",
          "Payments are not available right now.");
    }
  }

  String siteUrl() {
    String site = props.getSiteUrl();
    return (site == null || site.isBlank() ? "http://localhost:3000" : site.trim())
        .replaceAll("/+$", "");
  }

  String notifyUrl() {
    String configured = props.getPayhere().getNotifyUrl();
    return configured.isEmpty() ? siteUrl() + "/api/webhooks/payhere" : configured;
  }

  /** "Title (ORD-xxxx)", restricted to safe characters and 100 chars. */
  static String itemsLabel(String title, String orderNumber) {
    String clean = title == null ? "" : title.replaceAll("[^\\p{L}\\p{M}\\p{N} .,:'#/()+&\\-]", " ")
        .replaceAll("\\s+", " ").trim();
    String suffix = orderNumber == null ? "" : " (" + orderNumber + ")";
    int room = 100 - suffix.length();
    if (clean.length() > room) {
      clean = clean.substring(0, Math.max(0, room)).trim();
    }
    String label = (clean.isEmpty() ? "EZKEY order" : clean) + suffix;
    return label.length() > 100 ? label.substring(0, 100) : label;
  }

  /** PostgREST timestamps look like 2026-12-13T10:00:00.123456+00:00. */
  static String normalizeTimestamp(String value) {
    if (value == null) {
      return Instant.now().toString();
    }
    try {
      return java.time.OffsetDateTime.parse(value).toInstant().toString();
    } catch (Exception e) {
      return Instant.now().toString();
    }
  }
}
