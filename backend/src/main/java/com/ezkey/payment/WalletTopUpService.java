package com.ezkey.payment;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.SellerRateLimiter;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * "Add funds": the buyer pays PayHere and the amount is added to {@code profiles.balance}.
 *
 * <ol>
 *   <li>{@link #start}: records a pending {@code wallet_top_ups} row and returns the signed form
 *       the browser posts to PayHere, with order_id {@code TOPUP-<row id>}.
 *   <li>{@link #handleNotification}: PayHere's signed notification (already verified by
 *       {@link PayHereNotifyService}) credits the balance through {@code credit_wallet_top_up}.
 *   <li>{@link #status} / {@link #cancel} / {@link #expireStale}: the return page, the cancel page
 *       and a 5-minute job; each asks PayHere's Retrieval API first, so a payment whose
 *       notification never arrived (e.g. on localhost) is still credited.
 * </ol>
 *
 * The balance only grows through {@code credit_wallet_top_up}, which runs once per top-up.
 */
@Service
public class WalletTopUpService {

  private static final Logger log = LoggerFactory.getLogger(WalletTopUpService.class);

  /** Prefix of the PayHere order_id for top-ups (checkout orders use a bare UUID). */
  public static final String ORDER_PREFIX = "TOPUP-";
  static final String CURRENCY = "USD";
  static final BigDecimal DAILY_LIMIT = new BigDecimal("1000.00");
  static final int MAX_PENDING = 3;
  private static final String SELECT =
      "select=id,user_id,reference,amount,currency,status,transaction_ref,gateway_status_code,"
          + "created_at,credited_at";

  private final AppProperties props;
  private final SellerDataClient data;
  private final SellerRateLimiter rateLimiter;
  private final PayHereApiClient payhereApi;
  private final CheckoutService checkout;
  private final BillingDetailsStore billing;

  public WalletTopUpService(
      AppProperties props,
      SellerDataClient data,
      SellerRateLimiter rateLimiter,
      PayHereApiClient payhereApi,
      CheckoutService checkout,
      BillingDetailsStore billing) {
    this.props = props;
    this.data = data;
    this.rateLimiter = rateLimiter;
    this.payhereApi = payhereApi;
    this.checkout = checkout;
    this.billing = billing;
  }

  // ------------------------------------------------------------------ start

  public Map<String, Object> start(BuyerAuthService.Buyer buyer, TopUpRequest req) {
    AppProperties.PayHere ph = props.getPayhere();
    checkout.requireConfigured(ph);
    if (!ph.allowedCurrenciesList().contains(CURRENCY)) {
      throw new SellerException(503, "PAYMENTS_NOT_CONFIGURED",
          "Adding funds is not available right now.");
    }
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT, buyer.id());

    if (buyer.email() == null || !buyer.email().contains("@")) {
      throw SellerException.badRequest("Your account needs a verified e-mail address to pay.");
    }
    if (!"active".equals(Rows.text(buyer.profile(), "status", "active"))) {
      throw new SellerException(403, "ACCOUNT_RESTRICTED", "Your account cannot add funds.");
    }
    BigDecimal amount = req.amount().setScale(2, RoundingMode.HALF_UP);

    // Pending top-ups and 24-hour total (credited + in progress) are capped.
    Instant now = Instant.now();
    JsonNode recent = data.rows("wallet_top_ups",
        "select=amount,status,created_at&user_id=eq." + buyer.id()
            + "&status=in.(pending,succeeded)&created_at=gt."
            + SellerDataClient.enc(now.minus(Duration.ofHours(24)).toString()));
    Instant pendingCutoff = now.minus(expiry());
    int pending = 0;
    BigDecimal today = BigDecimal.ZERO;
    for (JsonNode row : recent) {
      boolean isPending = "pending".equals(Rows.text(row, "status"));
      if (isPending && created(row).isAfter(pendingCutoff)) {
        pending++;
      }
      if (!isPending || created(row).isAfter(pendingCutoff)) {
        today = today.add(Rows.money(row, "amount"));
      }
    }
    if (pending >= MAX_PENDING) {
      throw new SellerException(429, "TOO_MANY_UNPAID_TOP_UPS",
          "You have unfinished top-ups. Complete them or wait a few minutes before trying again.");
    }
    if (today.add(amount).compareTo(DAILY_LIMIT) > 0) {
      BigDecimal left = DAILY_LIMIT.subtract(today).max(BigDecimal.ZERO);
      throw new SellerException(409, "LIMIT_REACHED",
          "You can add up to $1000 in 24 hours. $" + PayHereSigner.formatAmount(left)
              + " left today.");
    }

    Map<String, Object> row = new LinkedHashMap<>();
    row.put("user_id", buyer.id());
    row.put("amount", PayHereSigner.formatAmount(amount));
    row.put("currency", CURRENCY);
    row.put("status", "pending");
    JsonNode inserted = data.insert("wallet_top_ups", row);
    JsonNode top = inserted != null && inserted.isArray() ? inserted.path(0) : inserted;
    String topUpId = SellerDataClient.uuid(Rows.text(top, "id"));
    String reference = Rows.text(top, "reference");
    String orderId = ORDER_PREFIX + topUpId;

    String site = checkout.siteUrl();
    Map<String, String> fields = new LinkedHashMap<>();
    fields.put("merchant_id", ph.getMerchantId());
    fields.put("return_url", site + "/payment/topup?id=" + topUpId);
    fields.put("cancel_url", site + "/payment/topup?id=" + topUpId + "&cancelled=1");
    fields.put("notify_url", checkout.notifyUrl());
    fields.put("order_id", orderId);
    fields.put("items", "EZKEY balance top-up (" + reference + ")");
    fields.put("currency", CURRENCY);
    fields.put("amount", PayHereSigner.formatAmount(amount));
    fields.put("first_name", req.firstName().trim());
    fields.put("last_name", req.lastName().trim());
    fields.put("email", buyer.email());
    fields.put("phone", req.phone().replace(" ", ""));
    fields.put("address", req.address().trim());
    fields.put("city", req.city().trim());
    fields.put("country", req.country().trim());
    fields.put("hash", PayHereSigner.checkoutHash(
        ph.getMerchantId(), orderId, amount, CURRENCY, ph.getMerchantSecret()));

    log.info("PayHere top-up started: {} buyer {} amount {} {}",
        reference, buyer.id(), PayHereSigner.formatAmount(amount), CURRENCY);
    billing.save(buyer.id(), req);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("top_up_id", topUpId);
    out.put("reference", reference);
    out.put("action", ph.checkoutUrl());
    out.put("fields", fields);
    return out;
  }

  // ------------------------------------------------------------------ status / cancel

  public Map<String, Object> status(BuyerAuthService.Buyer buyer, String topUpId) {
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT_STATUS, buyer.id());
    JsonNode top = own(buyer, topUpId);
    if ("pending".equals(Rows.text(top, "status")) && payhereApi.isEnabled()) {
      if (reconcile(top).orElse(false)) {
        top = own(buyer, topUpId);
      }
    }
    return view(top);
  }

  public Map<String, Object> cancel(BuyerAuthService.Buyer buyer, String topUpId) {
    rateLimiter.check(SellerRateLimiter.Limit.CHECKOUT_STATUS, buyer.id());
    JsonNode top = own(buyer, topUpId);
    if (!"pending".equals(Rows.text(top, "status"))) {
      return view(top);
    }
    // PayHere may have taken the money after all: never mark a paid top-up as cancelled.
    if (payhereApi.isEnabled()) {
      Optional<Boolean> credited = reconcile(top);
      if (credited.isEmpty()) {
        throw new SellerException(503, "TRY_AGAIN",
            "Could not check the payment with PayHere. Please try again shortly.");
      }
      if (credited.get()) {
        return view(own(buyer, topUpId));
      }
    }
    close(Rows.text(top, "id"), "cancelled", null, "Buyer cancelled the payment");
    return view(own(buyer, topUpId));
  }

  private JsonNode own(BuyerAuthService.Buyer buyer, String topUpId) {
    JsonNode top = data.firstRow("wallet_top_ups", SELECT + "&id=eq."
        + SellerDataClient.uuid(topUpId) + "&user_id=eq." + buyer.id());
    if (top == null) {
      throw SellerException.notFound("Top-up not found");
    }
    return top;
  }

  private Map<String, Object> view(JsonNode top) {
    String status = Rows.text(top, "status");
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("top_up_id", Rows.text(top, "id"));
    out.put("reference", Rows.text(top, "reference"));
    out.put("amount", Rows.money(top, "amount"));
    out.put("currency", Rows.text(top, "currency"));
    out.put("status", status);
    out.put("credited", "succeeded".equals(status));
    JsonNode profile = data.firstRow("profiles",
        "select=balance&id=eq." + SellerDataClient.uuid(Rows.text(top, "user_id")));
    out.put("balance", profile == null ? null : Rows.money(profile, "balance"));
    return out;
  }

  // ------------------------------------------------------------------ PayHere notification

  /** Load by PayHere order_id ({@code TOPUP-<uuid>}); null when it is not one of ours. */
  public JsonNode findByOrderId(String orderId) {
    if (orderId == null || !orderId.startsWith(ORDER_PREFIX)) {
      return null;
    }
    String id = orderId.substring(ORDER_PREFIX.length());
    if (!SellerDataClient.isUuid(id)) {
      return null;
    }
    return data.firstRow("wallet_top_ups", SELECT + "&id=eq." + SellerDataClient.uuid(id));
  }

  /**
   * Applies a notification whose merchant id, signature, amount and currency were already checked
   * by {@link PayHereNotifyService}. Returns the outcome written to payhere_notifications.
   */
  String handleNotification(JsonNode top, Map<String, String> p) {
    String code = p.get("status_code") == null ? "" : p.get("status_code").trim();
    String message = p.get("status_message");
    return switch (code) {
      case "2" -> notifiedSuccess(top, p.get("payment_id"), p.get("method"), message);
      case "0" -> {
        Map<String, Object> patch = new LinkedHashMap<>();
        patch.put("gateway_status_code", 0);
        patch.put("status_message", PaymentSettlementService.truncate(message, 200));
        data.patch("wallet_top_ups", "id=eq." + SellerDataClient.uuid(Rows.text(top, "id"))
            + "&status=eq.pending", patch);
        yield "topup_pending";
      }
      case "-1" -> close(Rows.text(top, "id"), "cancelled", -1, "Payment cancelled at PayHere")
          ? "topup_cancelled" : "stale";
      case "-2" -> close(Rows.text(top, "id"), "failed", -2, "Payment failed at PayHere")
          ? "topup_failed" : "stale";
      case "-3" -> chargeback(top, message);
      default -> "unknown_status";
    };
  }

  private String notifiedSuccess(JsonNode top, String paymentId, String method, String message) {
    if (paymentId == null || paymentId.isBlank() || paymentId.length() > 64) {
      return "missing_payment_id";
    }
    if ("succeeded".equals(Rows.text(top, "status"))) {
      return "duplicate";
    }
    if (payhereApi.isEnabled()) {
      PayHereApiClient.Lookup lookup = payhereApi.findPayments(ORDER_PREFIX + Rows.text(top, "id"));
      if (lookup.available()
          && PaymentSettlementService.matchingReceived(lookup, top, paymentId).isEmpty()) {
        flag(Rows.text(top, "id"), "Notification said paid, but PayHere's Retrieval API has no "
            + "matching received payment " + paymentId + ".");
        log.error("PayHere top-up notification {} not confirmed by the Retrieval API",
            Rows.text(top, "reference"));
        return "topup_not_confirmed_by_api";
      }
    }
    return credit(top, paymentId, method, message);
  }

  private String chargeback(JsonNode top, String message) {
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("status", "refunded");
    patch.put("gateway_status_code", -3);
    patch.put("needs_review", true);
    patch.put("review_reason", "Chargeback reported by PayHere. The amount was "
        + ("succeeded".equals(Rows.text(top, "status")) ? "already" : "not")
        + " added to the buyer's balance.");
    patch.put("status_message", PaymentSettlementService.truncate(message, 200));
    data.patch("wallet_top_ups", "id=eq." + SellerDataClient.uuid(Rows.text(top, "id")), patch);
    if ("succeeded".equals(Rows.text(top, "status"))) {
      // The money was credited and may be spent: freeze the account (place_order refuses
      // non-active buyers, payouts check it too) until an admin reviews the chargeback.
      try {
        data.patch("profiles",
            "id=eq." + SellerDataClient.uuid(Rows.text(top, "user_id")) + "&status=eq.active",
            Map.of("status", "suspended"));
      } catch (RuntimeException e) {
        log.error("Could not freeze account {} after a top-up chargeback: {}",
            Rows.text(top, "user_id"), e.getMessage());
      }
    }
    log.error("PAYHERE CHARGEBACK on top-up {} (user {}): account frozen for review",
        Rows.text(top, "reference"), Rows.text(top, "user_id"));
    return "topup_chargeback";
  }

  // ------------------------------------------------------------------ settle

  /**
   * Asks the Retrieval API whether this top-up was paid and credits it if a received payment with
   * the exact amount and currency exists. Empty when PayHere cannot be asked.
   */
  Optional<Boolean> reconcile(JsonNode top) {
    PayHereApiClient.Lookup lookup = payhereApi.findPayments(ORDER_PREFIX + Rows.text(top, "id"));
    if (!lookup.available()) {
      return Optional.empty();
    }
    Optional<PayHereApiClient.RemotePayment> match =
        PaymentSettlementService.matchingReceived(lookup, top, null);
    if (match.isEmpty()) {
      return Optional.of(false);
    }
    String outcome = credit(top, match.get().paymentId(), null,
        "Confirmed with PayHere Retrieval API");
    return Optional.of(outcome.startsWith("topup_credited") || "duplicate".equals(outcome));
  }

  private String credit(JsonNode top, String paymentId, String method, String message) {
    Map<String, Object> args = new LinkedHashMap<>();
    args.put("p_top_up_id", SellerDataClient.uuid(Rows.text(top, "id")));
    args.put("p_payment_id", paymentId);
    args.put("p_method", method == null ? null : PaymentSettlementService.truncate(method, 30));
    args.put("p_message", PaymentSettlementService.truncate(message, 200));
    JsonNode result = data.rpcAsService("credit_wallet_top_up", args);
    String outcome = result == null ? "" : result.path("outcome").asText("");
    log.info("PayHere top-up {} payment {}: {}", Rows.text(top, "reference"), paymentId, outcome);
    return switch (outcome) {
      case "credited" -> "topup_credited";
      case "already_credited" -> "duplicate";
      default -> {
        flag(Rows.text(top, "id"), "PayHere payment " + paymentId
            + " received but the top-up could not be credited (" + outcome + ").");
        log.error("PAYHERE TOP-UP NOT CREDITED: {} payment {} ({})",
            Rows.text(top, "reference"), paymentId, outcome);
        yield "topup_not_credited";
      }
    };
  }

  /** Closes a still-pending top-up; a credited one is never touched. */
  private boolean close(String topUpId, String status, Integer code, String message) {
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("status", status);
    if (code != null) {
      patch.put("gateway_status_code", code);
    }
    patch.put("status_message", PaymentSettlementService.truncate(message, 200));
    JsonNode updated = data.patch("wallet_top_ups",
        "id=eq." + SellerDataClient.uuid(topUpId) + "&status=eq.pending", patch);
    return updated != null && updated.size() > 0;
  }

  private void flag(String topUpId, String reason) {
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("needs_review", true);
    patch.put("review_reason", PaymentSettlementService.truncate(reason, 500));
    data.patch("wallet_top_ups", "id=eq." + SellerDataClient.uuid(topUpId), patch);
  }

  // ------------------------------------------------------------------ expiry job

  /**
   * Every 5 minutes: top-ups still pending after {@code PAYHERE_ORDER_EXPIRY_MINUTES} are checked
   * with PayHere (credited if paid) and otherwise closed as cancelled. A late notification still
   * credits a cancelled top-up, because the money was taken.
   */
  @Scheduled(initialDelayString = "PT3M", fixedDelayString = "PT5M")
  public void expireStale() {
    if (!props.getPayhere().isConfigured() || !props.hasAdminClient()) {
      return;
    }
    try {
      Instant cutoff = Instant.now().minus(expiry());
      JsonNode stale = data.rows("wallet_top_ups", SELECT + "&status=eq.pending&created_at=lt."
          + SellerDataClient.enc(cutoff.toString()) + "&order=created_at.asc&limit=50");
      for (JsonNode top : stale) {
        try {
          boolean longAgo = created(top).isBefore(Instant.now().minus(Duration.ofHours(24)));
          if (!longAgo && "0".equals(Rows.text(top, "gateway_status_code"))) {
            continue; // PayHere said the payment is still in progress
          }
          if (payhereApi.isEnabled()) {
            Optional<Boolean> credited = reconcile(top);
            if (credited.orElse(false) || (credited.isEmpty() && !longAgo)) {
              continue;
            }
          }
          close(Rows.text(top, "id"), "cancelled", null, "Payment was not completed in time");
        } catch (RuntimeException e) {
          log.warn("Could not expire top-up {}: {}", Rows.text(top, "reference"), e.getMessage());
        }
      }
    } catch (RuntimeException e) {
      log.warn("Top-up expiry run failed: {}", e.getMessage());
    }
  }

  private Duration expiry() {
    return Duration.ofMinutes(props.getPayhere().getOrderExpiryMinutes());
  }

  private static Instant created(JsonNode row) {
    return Instant.parse(CheckoutService.normalizeTimestamp(Rows.text(row, "created_at")));
  }
}
