package com.ezkey.receipt;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Emails the buyer a receipt / invoice when their PayHere payment succeeds, at the address they
 * registered with ({@code profiles.email}).
 *
 * <p>Exactly once: a send first claims the {@code payments} row (migration 017), and a row whose
 * {@code receipt_sent_at} is set is never sent again. A failed send releases the claim and counts
 * an attempt; {@link ReceiptEmailJob} retries until {@link #MAX_ATTEMPTS}. Email problems never
 * affect the payment itself.
 */
@Service
public class PaymentReceiptService {

  private static final Logger log = LoggerFactory.getLogger(PaymentReceiptService.class);

  static final int MAX_ATTEMPTS = 5;
  /** A claim older than this belongs to a send that died midway and may be taken over. */
  static final Duration CLAIM_TIMEOUT = Duration.ofMinutes(10);

  private final SellerDataClient data;
  private final ReceiptMailer mailer;
  private final AppProperties props;
  private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
    Thread t = new Thread(r, "receipt-mail");
    t.setDaemon(true);
    return t;
  });

  public PaymentReceiptService(SellerDataClient data, ReceiptMailer mailer, AppProperties props) {
    this.data = data;
    this.mailer = mailer;
    this.props = props;
  }

  public boolean isEnabled() {
    return mailer.isConfigured();
  }

  /**
   * Sends the receipt in the background, so the PayHere notification is answered without waiting
   * for the mail server.
   */
  public void sendSoon(String paymentId) {
    if (!isEnabled() || !SellerDataClient.isUuid(paymentId)) {
      return;
    }
    executor.execute(() -> {
      try {
        send(paymentId);
      } catch (RuntimeException e) {
        log.warn("Receipt email for payment {} could not be started: {}", paymentId, e.toString());
      }
    });
  }

  /** Sends the receipt for one succeeded payment if it is still unsent. True when sent now. */
  public boolean send(String paymentId) {
    if (!isEnabled()) {
      return false;
    }
    JsonNode payment = claim(paymentId);
    if (payment == null) {
      return false; // already sent, being sent elsewhere, not succeeded, or out of attempts
    }
    PaymentReceipt receipt;
    try {
      receipt = load(payment);
      if (receipt.buyerEmail() == null || !receipt.buyerEmail().contains("@")) {
        throw new IllegalStateException("The buyer has no registered email address.");
      }
      ReceiptEmailTemplate.Branding branding = branding();
      mailer.send(receipt.buyerEmail(), ReceiptEmailTemplate.subject(receipt),
          ReceiptEmailTemplate.html(receipt, branding), ReceiptEmailTemplate.text(receipt, branding));
    } catch (Exception e) {
      release(payment, e);
      return false;
    }

    Map<String, Object> sent = new LinkedHashMap<>();
    sent.put("receipt_sent_at", Instant.now().toString());
    sent.put("receipt_error", null);
    data.patch("payments", "id=eq." + Rows.text(payment, "id"), sent);
    log.info("Receipt email sent for order {}", receipt.orderNumber());
    return true;
  }

  /** Succeeded PayHere and balance payments of the last 3 days still waiting for their receipt. */
  public List<String> pendingPaymentIds(int limit) {
    String since = Instant.now().minus(Duration.ofDays(3)).toString();
    JsonNode rows = data.rows("payments",
        "select=id&gateway=in.(payhere,balance)&status=eq.succeeded&receipt_sent_at=is.null"
            + "&receipt_attempts=lt." + MAX_ATTEMPTS + "&paid_at=gt." + since
            + "&order=paid_at.asc&limit=" + Math.max(1, limit));
    return rows.findValuesAsText("id");
  }

  // ------------------------------------------------------------------ internals

  private JsonNode claim(String paymentId) {
    Instant now = Instant.now();
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("receipt_claimed_at", now.toString());
    JsonNode rows = data.patch("payments",
        "id=eq." + SellerDataClient.uuid(paymentId)
            + "&status=eq.succeeded&receipt_sent_at=is.null&receipt_attempts=lt." + MAX_ATTEMPTS
            + "&or=(receipt_claimed_at.is.null,receipt_claimed_at.lt." + now.minus(CLAIM_TIMEOUT) + ")",
        patch);
    return rows != null && rows.isArray() && !rows.isEmpty() ? rows.get(0) : null;
  }

  private void release(JsonNode payment, Exception e) {
    int attempts = Rows.integer(payment, "receipt_attempts") + 1;
    String reason = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("receipt_claimed_at", null);
    patch.put("receipt_attempts", attempts);
    patch.put("receipt_error", reason.length() > 300 ? reason.substring(0, 300) : reason);
    try {
      data.patch("payments", "id=eq." + Rows.text(payment, "id"), patch);
    } catch (RuntimeException ignored) {
      // The claim then expires after CLAIM_TIMEOUT and the job retries.
    }
    log.warn("Receipt email for payment {} failed (attempt {} of {}): {}",
        Rows.text(payment, "id"), attempts, MAX_ATTEMPTS, reason);
  }

  /** Reads the receipt's values from the payment's order, listing, buyer and seller rows. */
  PaymentReceipt load(JsonNode payment) {
    String orderId = SellerDataClient.uuid(Rows.text(payment, "order_id"));
    JsonNode order = required(data.firstRow("orders",
        "select=id,order_number,buyer_id,seller_id,listing_id,quantity,unit_price,total_price,status"
            + "&id=eq." + orderId), "order");
    String listingId = SellerDataClient.uuid(Rows.text(order, "listing_id"));
    String buyerId = SellerDataClient.uuid(Rows.text(order, "buyer_id"));
    String sellerId = SellerDataClient.uuid(Rows.text(order, "seller_id"));

    JsonNode listing = required(data.firstRow("listings",
        "select=title,platform,region,delivery_type,thumbnail_url,images&id=eq." + listingId), "listing");
    JsonNode buyer = required(data.firstRow("profiles",
        "select=email,display_name,username&id=eq." + buyerId), "buyer profile");
    JsonNode seller = data.firstRow("profiles", "select=display_name,username&id=eq." + sellerId);
    JsonNode vendor = data.firstRow("vendor_details", "select=business_name&user_id=eq." + sellerId);

    List<String> images = Rows.strings(listing, "images");
    String image = Rows.text(listing, "thumbnail_url");
    if ((image == null || image.isBlank()) && !images.isEmpty()) {
      image = images.get(0);
    }

    return new PaymentReceipt(
        Rows.text(payment, "id"),
        Rows.text(order, "id"),
        Rows.text(order, "order_number"),
        Rows.text(payment, "transaction_ref"),
        Rows.text(payment, "gateway_method"),
        Rows.money(payment, "amount"),
        Rows.text(payment, "currency", "USD"),
        timestamp(Rows.text(payment, "paid_at")),
        Rows.text(order, "status"),
        Rows.text(listing, "title"),
        Rows.text(listing, "platform"),
        Rows.text(listing, "region"),
        Rows.text(listing, "delivery_type"),
        image,
        Math.max(1, Rows.integer(order, "quantity")),
        Rows.money(order, "unit_price"),
        Rows.money(order, "total_price"),
        storeName(vendor, seller),
        firstNonBlank(Rows.text(buyer, "display_name"), Rows.text(buyer, "username")),
        Rows.text(buyer, "email"));
  }

  /** Same fallback as the public store page: business name, else the seller's profile name. */
  static String storeName(JsonNode vendor, JsonNode seller) {
    String name = firstNonBlank(
        vendor == null ? null : Rows.text(vendor, "business_name"),
        seller == null ? null : Rows.text(seller, "display_name"),
        seller == null ? null : Rows.text(seller, "username"));
    return name == null ? "EZKEY seller" : name;
  }

  private ReceiptEmailTemplate.Branding branding() {
    AppProperties.Mail mail = props.getMail();
    ZoneId zone;
    try {
      zone = ZoneId.of(mail.getTimeZone());
    } catch (RuntimeException e) {
      zone = ZoneId.of("Asia/Colombo");
    }
    return new ReceiptEmailTemplate.Branding(props.getSiteUrl(), mail.getCompanyName(),
        mail.getCompanyAddress(), mail.getCompanyRegistrationNo(), zone, logoUrl());
  }

  /**
   * Inboxes fetch the logo themselves, so it must be on a public host. Defaults to the public
   * Supabase Storage bucket "email-assets", which works even while the site runs on localhost.
   */
  String logoUrl() {
    String configured = props.getMail().getLogoUrl();
    if (!configured.isEmpty()) {
      return configured;
    }
    String supabaseUrl = props.getSupabase().getUrl();
    if (supabaseUrl == null || supabaseUrl.isBlank()) {
      return "";
    }
    return supabaseUrl.trim().replaceAll("/+$", "") + LOGO_OBJECT;
  }

  static final String LOGO_OBJECT = "/storage/v1/object/public/email-assets/ezkey-logo.png";

  private static JsonNode required(JsonNode row, String what) {
    if (row == null) {
      throw new IllegalStateException("The receipt's " + what + " was not found.");
    }
    return row;
  }

  static Instant timestamp(String value) {
    if (value == null || value.isBlank()) {
      return Instant.now();
    }
    try {
      return OffsetDateTime.parse(value).toInstant();
    } catch (RuntimeException e) {
      try {
        return Instant.parse(value);
      } catch (RuntimeException ignored) {
        return Instant.now();
      }
    }
  }

  private static String firstNonBlank(String... values) {
    for (String v : values) {
      if (v != null && !v.isBlank()) {
        return v.trim();
      }
    }
    return null;
  }
}
