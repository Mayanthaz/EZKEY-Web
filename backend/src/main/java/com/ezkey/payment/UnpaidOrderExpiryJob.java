package com.ezkey.payment;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Every 5 minutes: cancels orders that stayed unpaid longer than
 * {@code PAYHERE_ORDER_EXPIRY_MINUTES}, so abandoned checkouts do not hold stock and keys forever.
 *
 * <p>Before cancelling it asks PayHere (Retrieval API, when configured) whether the order was paid
 * after all, which also recovers payments whose notification never arrived. An order that PayHere
 * reported as "pending" (status 0, e.g. a bank payment in progress) or that cannot be checked right
 * now gets 24 hours instead.
 */
@Component
public class UnpaidOrderExpiryJob {

  private static final Logger log = LoggerFactory.getLogger(UnpaidOrderExpiryJob.class);
  private static final Duration LONG_GRACE = Duration.ofHours(24);
  private static final int BATCH = 50;

  private final AppProperties props;
  private final SellerDataClient data;
  private final PaymentSettlementService settlement;

  public UnpaidOrderExpiryJob(
      AppProperties props, SellerDataClient data, PaymentSettlementService settlement) {
    this.props = props;
    this.data = data;
    this.settlement = settlement;
  }

  @Scheduled(initialDelayString = "PT2M", fixedDelayString = "PT5M")
  public void run() {
    if (!props.getPayhere().isConfigured() || !props.hasAdminClient()) {
      return;
    }
    try {
      expireOnce(Instant.now());
    } catch (RuntimeException e) {
      log.warn("Unpaid order expiry run failed: {}", e.getMessage());
    }
  }

  void expireOnce(Instant now) {
    Instant cutoff = now.minus(Duration.ofMinutes(props.getPayhere().getOrderExpiryMinutes()));
    JsonNode escrows = data.rows("escrow_transactions",
        "select=order_id,payment_method,created_at&status=eq.pending&created_at=lt."
            + SellerDataClient.enc(cutoff.toString()) + "&order=created_at.asc&limit=" + BATCH);
    int cancelled = 0;
    int paid = 0;
    for (JsonNode escrow : escrows) {
      String orderId = Rows.text(escrow, "order_id");
      if (!SellerDataClient.isUuid(orderId)) {
        continue;
      }
      try {
        String result = expire(orderId, now);
        if ("cancelled".equals(result)) {
          cancelled++;
        } else if ("paid".equals(result)) {
          paid++;
        }
      } catch (RuntimeException e) {
        log.warn("Could not expire order {}: {}", orderId, e.getMessage());
      }
    }
    if (cancelled + paid > 0) {
      log.info("Unpaid order expiry: {} cancelled, {} recovered as paid", cancelled, paid);
    }
  }

  private String expire(String orderId, Instant now) {
    JsonNode order = settlement.order(orderId);
    if (order == null || !"pending".equals(Rows.text(order, "status"))) {
      return "skip";
    }
    boolean pastLongGrace = Instant.parse(CheckoutService.normalizeTimestamp(
        Rows.text(order, "created_at"))).isBefore(now.minus(LONG_GRACE));
    JsonNode payment = settlement.payherePayment(orderId);

    if (payment != null) {
      if (!pastLongGrace && "0".equals(Rows.text(payment, "gateway_status_code"))) {
        return "skip"; // PayHere said the payment is still in progress
      }
      Optional<Boolean> settled = settlement.reconcileWithPayHere(order, payment);
      if (settled.orElse(false)) {
        return "paid";
      }
      if (settled.isEmpty() && settlement.isApiEnabled() && !pastLongGrace) {
        return "skip"; // could not ask PayHere now; try again next run
      }
    }
    String minutes = String.valueOf(props.getPayhere().getOrderExpiryMinutes());
    boolean cancelled = settlement.cancelUnpaid(orderId,
        "Payment was not completed within " + minutes + " minutes", "cancelled");
    if (cancelled && payment != null && !settlement.isApiEnabled()) {
      // Without the Retrieval API we could not ask PayHere; if a notification was lost the buyer
      // may have paid. Leave it for an admin to check in the PayHere portal.
      try {
        data.patch("payments", "id=eq." + SellerDataClient.uuid(Rows.text(payment, "id")),
            java.util.Map.of("needs_review", true, "review_reason",
                "Cancelled unpaid after " + minutes + " minutes without checking PayHere "
                    + "(Retrieval API not configured). Confirm in the PayHere portal that no "
                    + "payment was received."));
      } catch (RuntimeException e) {
        log.warn("Could not flag cancelled order {} for review: {}", orderId, e.getMessage());
      }
      log.warn("Order {} cancelled without a PayHere check; flagged for review", orderId);
    }
    return cancelled ? "cancelled" : "skip";
  }
}
