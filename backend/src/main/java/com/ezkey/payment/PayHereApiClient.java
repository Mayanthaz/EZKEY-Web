package com.ezkey.payment;

import com.ezkey.config.AppProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * PayHere Merchant API, "Retrieval API" (support.payhere.lk/api-&amp;-mobile-sdk/retrieval-api).
 * Used to confirm a payment with PayHere directly, server to server, before an order is marked paid
 * and to recover payments whose notification never arrived.
 *
 * <p>Needs {@code PAYHERE_APP_ID} / {@code PAYHERE_APP_SECRET} (PayHere > Settings > API Keys).
 * The live API only answers from server IPs whitelisted by PayHere support.
 */
@Component
public class PayHereApiClient {

  private static final Logger log = LoggerFactory.getLogger(PayHereApiClient.class);

  /** One PayHere payment as the Retrieval API reports it. */
  public record RemotePayment(
      String paymentId, String orderId, String status, BigDecimal amount, String currency) {

    public boolean isReceived() {
      return "RECEIVED".equalsIgnoreCase(status);
    }
  }

  /** {@code available=false}: credentials missing or PayHere unreachable, so nothing is known. */
  public record Lookup(boolean available, List<RemotePayment> payments) {
    static Lookup unavailable() {
      return new Lookup(false, List.of());
    }
  }

  private final AppProperties props;
  private final ObjectMapper mapper;
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

  private String cachedToken;
  private long cachedTokenExpiresAt;

  public PayHereApiClient(AppProperties props, ObjectMapper mapper) {
    this.props = props;
    this.mapper = mapper;
  }

  public boolean isEnabled() {
    return props.getPayhere().hasApiCredentials();
  }

  /** Every payment PayHere has for this order id (PayHere does not enforce unique order ids). */
  public Lookup findPayments(String orderId) {
    if (!isEnabled()) {
      return Lookup.unavailable();
    }
    try {
      String token = accessToken();
      if (token == null) {
        return Lookup.unavailable();
      }
      HttpRequest request =
          HttpRequest.newBuilder()
              .uri(URI.create(props.getPayhere().baseUrl() + "/merchant/v1/payment/search?order_id="
                  + URLEncoder.encode(orderId, StandardCharsets.UTF_8)))
              .header("Authorization", "Bearer " + token)
              .header("Content-Type", "application/json")
              .timeout(Duration.ofSeconds(15))
              .GET()
              .build();
      HttpResponse<String> res = http.send(request, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() == 401) {
        invalidateToken();
      }
      JsonNode body = mapper.readTree(res.body() == null ? "{}" : res.body());
      int status = body.path("status").asInt(Integer.MIN_VALUE);
      if (status == -1) {
        // "No payments found" is a real answer, not an outage.
        return new Lookup(true, List.of());
      }
      if (res.statusCode() != 200 || status != 1 || !body.path("data").isArray()) {
        log.warn("PayHere retrieval for order {} -> HTTP {} status {} msg {}",
            orderId, res.statusCode(), status, body.path("msg").asText(""));
        return Lookup.unavailable();
      }
      List<RemotePayment> payments = new ArrayList<>();
      for (JsonNode p : body.path("data")) {
        BigDecimal amount = null;
        try {
          amount = new BigDecimal(p.path("amount").asText());
        } catch (NumberFormatException ignored) {
          // amount stays null: never treated as a match
        }
        payments.add(new RemotePayment(
            p.path("payment_id").asText(""),
            p.path("order_id").asText(""),
            p.path("status").asText(""),
            amount,
            p.path("currency").asText("")));
      }
      return new Lookup(true, payments);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return Lookup.unavailable();
    } catch (Exception e) {
      log.warn("PayHere retrieval for order {} failed: {}", orderId, e.toString());
      return Lookup.unavailable();
    }
  }

  private synchronized void invalidateToken() {
    cachedToken = null;
    cachedTokenExpiresAt = 0;
  }

  private synchronized String accessToken() throws Exception {
    long now = System.currentTimeMillis();
    if (cachedToken != null && now < cachedTokenExpiresAt) {
      return cachedToken;
    }
    String basic = Base64.getEncoder().encodeToString(
        (props.getPayhere().getAppId() + ":" + props.getPayhere().getAppSecret())
            .getBytes(StandardCharsets.UTF_8));
    HttpRequest request =
        HttpRequest.newBuilder()
            .uri(URI.create(props.getPayhere().baseUrl() + "/merchant/v1/oauth/token"))
            .header("Authorization", "Basic " + basic)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .timeout(Duration.ofSeconds(15))
            .POST(HttpRequest.BodyPublishers.ofString("grant_type=client_credentials"))
            .build();
    HttpResponse<String> res = http.send(request, HttpResponse.BodyHandlers.ofString());
    if (res.statusCode() != 200) {
      log.warn("PayHere OAuth token request -> HTTP {}", res.statusCode());
      return null;
    }
    JsonNode body = mapper.readTree(res.body());
    String token = body.path("access_token").asText(null);
    if (token == null || token.isBlank()) {
      return null;
    }
    long expiresIn = body.path("expires_in").asLong(300);
    // Renew a minute early.
    cachedToken = token;
    cachedTokenExpiresAt = now + Math.max(30, expiresIn - 60) * 1000;
    return token;
  }
}
