package com.ezkey.payment;

import com.ezkey.delivery.InstantDeliveryService;
import com.ezkey.receipt.PaymentReceiptService;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * The only code that moves an order to "paid" or cancels an unpaid one. Every path (PayHere
 * notification, return-page check, expiry job, buyer cancel) goes through here, and every step is
 * conditional in the database, so running the same step twice or concurrently is harmless.
 */
@Service
public class PaymentSettlementService {

  private static final Logger log = LoggerFactory.getLogger(PaymentSettlementService.class);

  static final String ORDER_SELECT =
      "select=id,order_number,buyer_id,seller_id,listing_id,quantity,total_price,status,created_at";
  static final String PAYMENT_SELECT =
      "select=id,order_id,amount,currency,status,transaction_ref,gateway_status_code,needs_review,"
          + "created_at";

  private final SellerDataClient data;
  private final PayHereApiClient payhereApi;
  private final InstantDeliveryService delivery;
  private final PaymentReceiptService receipts;

  public PaymentSettlementService(
      SellerDataClient data, PayHereApiClient payhereApi, InstantDeliveryService delivery,
      PaymentReceiptService receipts) {
    this.data = data;
    this.payhereApi = payhereApi;
    this.delivery = delivery;
    this.receipts = receipts;
  }

  public boolean isApiEnabled() {
    return payhereApi.isEnabled();
  }

  public JsonNode order(String orderId) {
    return data.firstRow("orders", ORDER_SELECT + "&id=eq." + SellerDataClient.uuid(orderId));
  }

  public JsonNode payherePayment(String orderId) {
    return data.firstRow(
        "payments",
        PAYMENT_SELECT + "&gateway=eq.payhere&order_id=eq." + SellerDataClient.uuid(orderId));
  }

  /** Result of {@link #markPaid}. */
  public enum PaidOutcome {
    /** The order moved to paid now. */
    CONFIRMED,
    /** It was already paid (duplicate notification, or another path got there first). */
    ALREADY_PAID,
    /** Money arrived for an order that is no longer payable; flagged for an admin refund. */
    NEEDS_REVIEW
  }

  /**
   * Records a verified successful PayHere payment, moves the order to paid (escrow held) and, for
   * an instant listing, delivers it from the seller's key vault. Callers must already have checked the signature (or the Retrieval API), the amount and the
   * currency.
   */
  public PaidOutcome markPaid(
      JsonNode order, JsonNode payment, String payherePaymentId, String method, String message) {
    String orderId = Rows.text(order, "id");
    String paymentRowId = Rows.text(payment, "id");

    Map<String, Object> paymentPatch = new LinkedHashMap<>();
    paymentPatch.put("status", "succeeded");
    paymentPatch.put("transaction_ref", payherePaymentId);
    paymentPatch.put("paid_at", Instant.now().toString());
    paymentPatch.put("gateway_status_code", 2);
    if (method != null) {
      paymentPatch.put("gateway_method", truncate(method, 30));
    }
    if (message != null) {
      paymentPatch.put("status_message", truncate(message, 200));
    }

    PaidOutcome outcome;
    if ("pending".equals(Rows.text(order, "status"))) {
      try {
        Map<String, Object> args = new LinkedHashMap<>();
        args.put("p_order_id", orderId);
        args.put("p_payment_intent_id", "payhere:" + payherePaymentId);
        data.rpcAsService("confirm_payment", args);
        outcome = PaidOutcome.CONFIRMED;
      } catch (SellerException e) {
        if (e.getStatus() != 409) {
          throw e;
        }
        // Escrow was no longer pending: someone else settled it, or the order was cancelled.
        outcome = stateAfterRace(orderId);
      }
    } else if (isPaidState(Rows.text(order, "status"))) {
      outcome = PaidOutcome.ALREADY_PAID;
    } else {
      outcome = PaidOutcome.NEEDS_REVIEW;
    }

    if (outcome == PaidOutcome.NEEDS_REVIEW) {
      paymentPatch.put("needs_review", true);
      paymentPatch.put("review_reason",
          "Payment received after the order was " + Rows.text(order, "status")
              + ". Refund the buyer in PayHere or restore the order.");
      log.error("PAYHERE REFUND NEEDED: payment {} received for order {} in status {}",
          payherePaymentId, orderId, Rows.text(order, "status"));
    }
    data.patch("payments", "id=eq." + SellerDataClient.uuid(paymentRowId), paymentPatch);

    // Instant listings: hand the buyer their key / account now. Never fails the payment; a
    // delivery that cannot happen yet is retried by InstantDeliveryJob.
    if (outcome != PaidOutcome.NEEDS_REVIEW) {
      delivery.deliver(orderId);
      // Email the buyer their receipt (in the background, exactly once per payment). After
      // delivery, so it can say whether the key is already in their vault.
      receipts.sendSoon(paymentRowId);
    }
    return outcome;
  }

  /**
   * An order that {@code place_order} already paid from the buyer's balance (order paid, escrow
   * held): records the succeeded payment, which instant delivery requires, then delivers and
   * emails the receipt exactly like a PayHere payment. Returns whether the key is delivered.
   */
  public boolean settleBalanceOrder(String orderId, BigDecimal amount, String currency) {
    String id = SellerDataClient.uuid(orderId);
    Map<String, Object> payment = new LinkedHashMap<>();
    payment.put("order_id", id);
    payment.put("amount", PayHereSigner.formatAmount(amount));
    payment.put("currency", currency);
    payment.put("payment_method", "balance");
    payment.put("gateway", "balance");
    payment.put("gateway_method", "EZKEY_BALANCE");
    payment.put("status", "succeeded");
    payment.put("transaction_ref", "BAL-" + id);
    payment.put("paid_at", Instant.now().toString());
    String paymentRowId;
    try {
      // Migration 021 writes this row inside place_order's transaction; older databases don't.
      JsonNode existing = data.firstRow("payments",
          "select=id&transaction_ref=eq." + SellerDataClient.enc("BAL-" + id));
      if (existing != null) {
        paymentRowId = Rows.text(existing, "id");
      } else {
        JsonNode inserted = data.insert("payments", payment);
        JsonNode row = inserted != null && inserted.isArray() ? inserted.path(0) : inserted;
        paymentRowId = Rows.text(row, "id");
      }
    } catch (RuntimeException e) {
      // The money is already taken and the order is paid; the seller can still deliver by hand.
      log.error("BALANCE PAYMENT NOT RECORDED for paid order {}: {}", id, e.getMessage());
      return false;
    }
    boolean delivered = delivery.deliver(id) == InstantDeliveryService.Outcome.DELIVERED;
    if (paymentRowId != null) {
      receipts.sendSoon(paymentRowId);
    }
    return delivered;
  }

  private PaidOutcome stateAfterRace(String orderId) {
    JsonNode fresh = order(orderId);
    return fresh != null && isPaidState(Rows.text(fresh, "status"))
        ? PaidOutcome.ALREADY_PAID
        : PaidOutcome.NEEDS_REVIEW;
  }

  static boolean isPaidState(String status) {
    return "paid".equals(status) || "processing".equals(status) || "delivered".equals(status)
        || "completed".equals(status);
  }

  /**
   * Cancels an unpaid order, returning its stock and reserved keys, and closes its pending PayHere
   * payment with {@code paymentStatus} ({@code cancelled} or {@code failed}). Returns false when
   * the order was no longer unpaid.
   */
  public boolean cancelUnpaid(String orderId, String reason, String paymentStatus) {
    Map<String, Object> args = new LinkedHashMap<>();
    args.put("p_order_id", SellerDataClient.uuid(orderId));
    args.put("p_reason", truncate(reason, 200));
    boolean cancelled;
    try {
      JsonNode result = data.rpcAsService("cancel_unpaid_order", args);
      cancelled = result != null && result.asBoolean(false);
    } catch (SellerException e) {
      if (e.getStatus() != 409) {
        throw e;
      }
      cancelled = false;
    }
    if (!cancelled) {
      return false;
    }
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("status", paymentStatus);
    patch.put("status_message", truncate(reason, 200));
    // Only a still-pending payment is closed; a succeeded one is never overwritten.
    data.patch("payments",
        "gateway=eq.payhere&status=eq.pending&order_id=eq." + SellerDataClient.uuid(orderId),
        patch);
    return true;
  }

  /**
   * Asks PayHere's Retrieval API whether this order was paid and, if a received payment with the
   * exact amount and currency exists, settles the order. Empty when the API is not configured or
   * not reachable (nothing is known then).
   */
  public Optional<Boolean> reconcileWithPayHere(JsonNode order, JsonNode payment) {
    PayHereApiClient.Lookup lookup = payhereApi.findPayments(Rows.text(order, "id"));
    if (!lookup.available()) {
      return Optional.empty();
    }
    Optional<PayHereApiClient.RemotePayment> match = matchingReceived(lookup, payment, null);
    if (match.isEmpty()) {
      return Optional.of(false);
    }
    PaidOutcome outcome = markPaid(order, payment, match.get().paymentId(), null,
        "Confirmed with PayHere Retrieval API");
    return Optional.of(outcome != PaidOutcome.NEEDS_REVIEW);
  }

  /**
   * A RECEIVED payment for this order with the expected amount and currency (and, when given, the
   * expected PayHere payment id).
   */
  static Optional<PayHereApiClient.RemotePayment> matchingReceived(
      PayHereApiClient.Lookup lookup, JsonNode payment, String expectedPaymentId) {
    BigDecimal amount = Rows.money(payment, "amount");
    String currency = Rows.text(payment, "currency");
    return lookup.payments().stream()
        .filter(PayHereApiClient.RemotePayment::isReceived)
        .filter(p -> p.amount() != null && p.amount().compareTo(amount) == 0)
        .filter(p -> p.currency() != null && p.currency().equalsIgnoreCase(currency))
        .filter(p -> expectedPaymentId == null || expectedPaymentId.equals(p.paymentId()))
        .findFirst();
  }

  static String truncate(String value, int max) {
    if (value == null) {
      return null;
    }
    return value.length() <= max ? value : value.substring(0, max);
  }
}
