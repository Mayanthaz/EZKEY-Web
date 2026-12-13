package com.ezkey.delivery;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Every 2 minutes: delivers paid instant orders that are still waiting, for example because the
 * seller's vault was empty at payment time and has been restocked since, or because the backend
 * stopped between "paid" and "delivered". Orders older than 14 days are left to the seller.
 */
@Component
public class InstantDeliveryJob {

  private static final Logger log = LoggerFactory.getLogger(InstantDeliveryJob.class);
  private static final Duration MAX_AGE = Duration.ofDays(14);
  private static final int BATCH = 50;

  private final AppProperties props;
  private final SellerDataClient data;
  private final InstantDeliveryService delivery;

  public InstantDeliveryJob(
      AppProperties props, SellerDataClient data, InstantDeliveryService delivery) {
    this.props = props;
    this.data = data;
    this.delivery = delivery;
  }

  @Scheduled(initialDelayString = "PT1M", fixedDelayString = "PT2M")
  public void run() {
    if (!props.hasAdminClient()) {
      return;
    }
    try {
      runOnce(Instant.now());
    } catch (RuntimeException e) {
      log.warn("Instant delivery retry run failed: {}", e.getMessage());
    }
  }

  void runOnce(Instant now) {
    JsonNode orders = data.rows("orders",
        "select=id,listing:listings!inner(delivery_type)"
            + "&status=in.(paid,processing)&listing.delivery_type=eq.instant"
            + "&created_at=gt." + SellerDataClient.enc(now.minus(MAX_AGE).toString())
            + "&order=created_at.desc&limit=" + BATCH);
    int delivered = 0;
    for (JsonNode order : orders) {
      if (delivery.deliver(Rows.text(order, "id")) == InstantDeliveryService.Outcome.DELIVERED) {
        delivered++;
      }
    }
    if (delivered > 0) {
      log.info("Instant delivery retry: {} order(s) delivered", delivered);
    }
  }
}
