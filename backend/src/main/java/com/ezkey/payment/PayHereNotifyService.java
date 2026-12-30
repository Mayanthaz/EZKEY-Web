package com.ezkey.payment;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Handles PayHere's server-to-server payment notification ({@code notify_url}).
 *
 * <p>Order of checks, each one required before the next:
 *
 * <ol>
 *   <li>{@code merchant_id} is ours.
 *   <li>{@code md5sig} matches (computed with the merchant secret, compared in constant time).
 *   <li>The order and its pending PayHere payment exist.
 *   <li>{@code payhere_amount} and {@code payhere_currency} equal what we asked for.
 *   <li>For a success, when the Retrieval API is configured, PayHere confirms the payment
 *       exists with the same id, amount and currency.
 * </ol>
 *
 * Every call is logged to {@code payhere_notifications}. Repeated notifications are harmless.
 */
@Service
public class PayHereNotifyService {

  private static final Logger log = LoggerFactory.getLogger(PayHereNotifyService.class);

  /** What to answer PayHere: 200 for everything we accepted or deliberately ignored. */
  public enum Result {
    OK,
    BAD_REQUEST,
    NOT_CONFIGURED
  }

  private final AppProperties props;
  private final SellerDataClient data;
  private final PaymentSettlementService settlement;
  private final PayHereApiClient payhereApi;
  private final WalletTopUpService topUps;

  public PayHereNotifyService(
      AppProperties props,
      SellerDataClient data,
      PaymentSettlementService settlement,
      PayHereApiClient payhereApi,
      WalletTopUpService topUps) {
    this.props = props;
    this.data = data;
    this.settlement = settlement;
    this.payhereApi = payhereApi;
    this.topUps = topUps;
  }

  /** True when the notification is for our merchant id and correctly signed. No database work. */
  public boolean isAuthentic(Map<String, String> p) {
    AppProperties.PayHere ph = props.getPayhere();
    String merchantId = p.get("merchant_id");
    return ph.isConfigured()
        && merchantId != null
        && ph.getMerchantId().equals(merchantId.trim())
        && PayHereSigner.isValidNotification(
            merchantId, p.get("order_id"), p.get("payhere_amount"), p.get("payhere_currency"),
            p.get("status_code"), p.get("md5sig"), ph.getMerchantSecret());
  }

  public Result handle(Map<String, String> p, String remoteIp) {
    AppProperties.PayHere ph = props.getPayhere();
    if (!ph.isConfigured()) {
      log.error("PayHere notification received but PAYHERE_MERCHANT_ID/SECRET are not set");
      return Result.NOT_CONFIGURED;
    }

    String merchantId = p.get("merchant_id");
    String orderId = p.get("order_id");
    String amount = p.get("payhere_amount");
    String currency = p.get("payhere_currency");
    String statusCode = p.get("status_code");
    String md5sig = p.get("md5sig");

    if (isBlank(merchantId) || isBlank(orderId) || isBlank(amount) || isBlank(currency)
        || isBlank(statusCode) || isBlank(md5sig)) {
      record(p, false, "missing_fields", remoteIp);
      return Result.BAD_REQUEST;
    }
    if (!ph.getMerchantId().equals(merchantId.trim())) {
      record(p, false, "wrong_merchant", remoteIp);
      log.warn("PayHere notification for another merchant id from {}", remoteIp);
      return Result.BAD_REQUEST;
    }
    if (!PayHereSigner.isValidNotification(
        merchantId, orderId, amount, currency, statusCode, md5sig, ph.getMerchantSecret())) {
      record(p, false, "bad_signature", remoteIp);
      log.warn("PayHere notification with an invalid signature from {} (order {})",
          remoteIp, safe(orderId));
      return Result.BAD_REQUEST;
    }

    // ---- authentic from here on ----
    if (orderId.startsWith(WalletTopUpService.ORDER_PREFIX)) {
      record(p, true, topUp(orderId, amount, currency, p), remoteIp);
      return Result.OK;
    }
    if (!SellerDataClient.isUuid(orderId)) {
      record(p, true, "unknown_order", remoteIp);
      return Result.OK;
    }
    JsonNode order = settlement.order(orderId);
    JsonNode payment = order == null ? null : settlement.payherePayment(orderId);
    if (order == null || payment == null) {
      record(p, true, "unknown_order", remoteIp);
      log.warn("PayHere notification for unknown order {}", orderId);
      return Result.OK;
    }

    if (!amountMatches(amount, Rows.money(payment, "amount"))
        || !currency.trim().equalsIgnoreCase(Rows.text(payment, "currency"))) {
      flag(payment, "PayHere reported " + safe(amount) + " " + safe(currency)
          + " but the order expects " + Rows.text(payment, "amount") + " "
          + Rows.text(payment, "currency") + ".");
      record(p, true, "amount_mismatch", remoteIp);
      log.error("PayHere amount/currency mismatch on order {}: got {} {}", orderId, amount, currency);
      return Result.OK;
    }

    String outcome = switch (statusCode.trim()) {
      case "2" -> success(order, payment, p);
      case "0" -> pending(payment, p);
      case "-1" -> failedOrCancelled(order, payment, "cancelled", "Payment cancelled at PayHere");
      case "-2" -> failedOrCancelled(order, payment, "failed", "Payment failed at PayHere");
      case "-3" -> chargeback(order, payment, p);
      default -> "unknown_status";
    };
    record(p, true, outcome, remoteIp);
    return Result.OK;
  }

  // ------------------------------------------------------------------ wallet top-ups

  private String topUp(String orderId, String amount, String currency, Map<String, String> p) {
    JsonNode top = topUps.findByOrderId(orderId.trim());
    if (top == null) {
      log.warn("PayHere notification for unknown top-up {}", safe(orderId));
      return "unknown_top_up";
    }
    if (!amountMatches(amount, Rows.money(top, "amount"))
        || !currency.trim().equalsIgnoreCase(Rows.text(top, "currency"))) {
      Map<String, Object> patch = new LinkedHashMap<>();
      patch.put("needs_review", true);
      patch.put("review_reason", PaymentSettlementService.truncate("PayHere reported "
          + safe(amount) + " " + safe(currency) + " but the top-up expects "
          + Rows.text(top, "amount") + " " + Rows.text(top, "currency") + ".", 500));
      data.patch("wallet_top_ups", "id=eq." + SellerDataClient.uuid(Rows.text(top, "id")), patch);
      log.error("PayHere amount/currency mismatch on top-up {}: got {} {}",
          Rows.text(top, "reference"), safe(amount), safe(currency));
      return "amount_mismatch";
    }
    return topUps.handleNotification(top, p);
  }

  // ------------------------------------------------------------------ status handlers

  private String success(JsonNode order, JsonNode payment, Map<String, String> p) {
    String paymentId = p.get("payment_id");
    if (isBlank(paymentId) || paymentId.length() > 64) {
      return "missing_payment_id";
    }
    if ("succeeded".equals(Rows.text(payment, "status"))) {
      return "duplicate";
    }

    // Defence in depth: ask PayHere directly when we can.
    if (payhereApi.isEnabled()) {
      PayHereApiClient.Lookup lookup = payhereApi.findPayments(Rows.text(order, "id"));
      if (lookup.available()
          && PaymentSettlementService.matchingReceived(lookup, payment, paymentId).isEmpty()) {
        flag(payment, "Notification said paid, but PayHere's Retrieval API has no matching "
            + "received payment " + paymentId + ".");
        log.error("PayHere notification for order {} not confirmed by the Retrieval API",
            Rows.text(order, "id"));
        return "not_confirmed_by_api";
      }
      if (!lookup.available()) {
        log.warn("PayHere Retrieval API unavailable; order {} settled on the verified signature",
            Rows.text(order, "id"));
      }
    }

    PaymentSettlementService.PaidOutcome outcome =
        settlement.markPaid(order, payment, paymentId, p.get("method"), p.get("status_message"));
    log.info("PayHere payment {} for order {}: {}", paymentId, Rows.text(order, "id"), outcome);
    return switch (outcome) {
      case CONFIRMED -> "paid";
      case ALREADY_PAID -> "duplicate";
      case NEEDS_REVIEW -> "paid_needs_review";
    };
  }

  private String pending(JsonNode payment, Map<String, String> p) {
    if (!"pending".equals(Rows.text(payment, "status"))) {
      return "stale";
    }
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("gateway_status_code", 0);
    patch.put("status_message", PaymentSettlementService.truncate(p.get("status_message"), 200));
    if (p.get("method") != null) {
      patch.put("gateway_method", PaymentSettlementService.truncate(p.get("method"), 30));
    }
    data.patch("payments", "id=eq." + SellerDataClient.uuid(Rows.text(payment, "id"))
        + "&status=eq.pending", patch);
    return "pending";
  }

  private String failedOrCancelled(
      JsonNode order, JsonNode payment, String paymentStatus, String reason) {
    if (!"pending".equals(Rows.text(payment, "status"))) {
      // A late failure after a success (or a repeat) never undoes a payment.
      return "stale";
    }
    boolean cancelled = settlement.cancelUnpaid(Rows.text(order, "id"), reason, paymentStatus);
    return cancelled ? paymentStatus : "stale";
  }

  private String chargeback(JsonNode order, JsonNode payment, Map<String, String> p) {
    String orderId = SellerDataClient.uuid(Rows.text(order, "id"));
    Map<String, Object> paymentPatch = new LinkedHashMap<>();
    paymentPatch.put("status", "refunded");
    paymentPatch.put("gateway_status_code", -3);
    paymentPatch.put("needs_review", true);
    paymentPatch.put("review_reason", "Chargeback reported by PayHere.");
    paymentPatch.put("status_message",
        PaymentSettlementService.truncate(p.get("status_message"), 200));
    data.patch("payments", "id=eq." + SellerDataClient.uuid(Rows.text(payment, "id")),
        paymentPatch);
    // Freeze the money: mark the order and escrow disputed for an admin to resolve.
    data.patch("orders", "id=eq." + orderId + "&status=in.(paid,processing,delivered,completed)",
        Map.of("status", "disputed"));
    data.patch("escrow_transactions",
        "order_id=eq." + orderId + "&status=in.(held,released,completed)",
        Map.of("status", "disputed"));
    log.error("PAYHERE CHARGEBACK on order {} (payment {})", orderId, p.get("payment_id"));
    return "chargeback";
  }

  // ------------------------------------------------------------------ helpers

  private void flag(JsonNode payment, String reason) {
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("needs_review", true);
    patch.put("review_reason", PaymentSettlementService.truncate(reason, 500));
    data.patch("payments", "id=eq." + SellerDataClient.uuid(Rows.text(payment, "id")), patch);
  }

  /** Logs the call. Never fails the request: the log is for audit, not for correctness. */
  private void record(Map<String, String> p, boolean signatureValid, String outcome, String ip) {
    try {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("order_id", PaymentSettlementService.truncate(p.get("order_id"), 64));
      row.put("payment_id", PaymentSettlementService.truncate(p.get("payment_id"), 64));
      row.put("status_code", PaymentSettlementService.truncate(p.get("status_code"), 8));
      row.put("amount", PaymentSettlementService.truncate(p.get("payhere_amount"), 32));
      row.put("currency", PaymentSettlementService.truncate(p.get("payhere_currency"), 8));
      row.put("method", PaymentSettlementService.truncate(p.get("method"), 30));
      row.put("signature_valid", signatureValid);
      row.put("outcome", outcome);
      row.put("remote_ip", PaymentSettlementService.truncate(ip, 64));
      data.insert("payhere_notifications", row);
    } catch (RuntimeException e) {
      log.warn("Could not log PayHere notification: {}", e.getMessage());
    }
  }

  static boolean amountMatches(String posted, BigDecimal expected) {
    try {
      return expected != null && new BigDecimal(posted.trim()).compareTo(expected) == 0;
    } catch (NumberFormatException e) {
      return false;
    }
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }

  /** For log lines: no control characters, bounded length. */
  private static String safe(String value) {
    if (value == null) {
      return "";
    }
    String clean = value.replaceAll("[^A-Za-z0-9._\\-]", "?");
    return clean.length() > 64 ? clean.substring(0, 64) : clean;
  }
}
