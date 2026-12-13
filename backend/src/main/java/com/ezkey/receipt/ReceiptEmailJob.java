package com.ezkey.receipt;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Retries receipt emails that did not go out when the payment was confirmed (mail server down,
 * backend restarted mid-send, email settings added later). Looks at succeeded PayHere payments of
 * the last 3 days; each gets at most {@link PaymentReceiptService#MAX_ATTEMPTS} tries.
 */
@Component
public class ReceiptEmailJob {

  private static final Logger log = LoggerFactory.getLogger(ReceiptEmailJob.class);

  private final PaymentReceiptService receipts;

  public ReceiptEmailJob(PaymentReceiptService receipts) {
    this.receipts = receipts;
  }

  @Scheduled(initialDelayString = "PT1M", fixedDelayString = "PT5M")
  public void run() {
    if (!receipts.isEnabled()) {
      return;
    }
    try {
      for (String paymentId : receipts.pendingPaymentIds(20)) {
        receipts.send(paymentId);
      }
    } catch (RuntimeException e) {
      log.warn("Receipt email retry run failed: {}", e.toString());
    }
  }
}
