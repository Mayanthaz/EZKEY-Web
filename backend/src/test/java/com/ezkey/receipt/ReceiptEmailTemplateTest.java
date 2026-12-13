package com.ezkey.receipt;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneId;
import org.junit.jupiter.api.Test;

class ReceiptEmailTemplateTest {

  private static final ReceiptEmailTemplate.Branding BRANDING = new ReceiptEmailTemplate.Branding(
      "https://ezkey.lk/", "EZKEY Marketplace", "12 Galle Road, Colombo 03", "PV 00123456",
      ZoneId.of("Asia/Colombo"), "https://cdn.example.com/ezkey-logo.png");

  private static PaymentReceipt receipt(String status, String title, String image) {
    return new PaymentReceipt(
        "22222222-2222-2222-2222-222222222222", "11111111-1111-1111-1111-111111111111",
        "ORD-3f9a2c1e", "320027150501", "VISA", new BigDecimal("59.98"), "USD",
        Instant.parse("2026-12-13T10:12:00Z"), status, title, "steam", "global", "instant", image,
        2, new BigDecimal("29.99"), new BigDecimal("59.98"), "NovaKeys Store", "Kalana Nilanka",
        "kalana@example.com");
  }

  @Test
  void showsEveryReferenceAndAmountFromTheOrder() {
    String html = ReceiptEmailTemplate.html(
        receipt("delivered", "Elden Ring Nightreign", "/uploads/listings/a.jpg"), BRANDING);

    assertThat(html)
        .contains("INV-3f9a2c1e")
        .contains("ORD-3f9a2c1e")
        .contains("320027150501")
        .contains("13 Dec 2026, 3:42 PM IST")
        .contains("Visa via PayHere")
        .contains("Elden Ring Nightreign")
        .contains("Platform: Steam (Global) · Instant delivery")
        .contains("NovaKeys Store")
        .contains("Qty 2 &times; USD 29.99")
        .contains("USD 59.98")
        .contains("Thanks, Kalana.")
        .contains("kalana@example.com")
        .contains("12 Galle Road, Colombo 03")
        .contains("Reg. no. PV 00123456")
        // Relative listing image made absolute so email clients can load it.
        .contains("src=\"https://ezkey.lk/uploads/listings/a.jpg\"")
        .contains("src=\"https://cdn.example.com/ezkey-logo.png\"")
        .contains("Your key is waiting in your vault")
        .contains("href=\"https://ezkey.lk/dashboard/buyer/keys\"");
    assertThat(ReceiptEmailTemplate.subject(receipt("delivered", "x", null)))
        .isEqualTo("Your EZKEY receipt for order ORD-3f9a2c1e");
  }

  @Test
  void anOrderNotDeliveredYetPointsToTheOrdersPage() {
    String html = ReceiptEmailTemplate.html(receipt("paid", "Game", null), BRANDING);
    assertThat(html)
        .contains("Your order is being prepared")
        .contains("Track my order")
        .contains("href=\"https://ezkey.lk/dashboard/buyer/orders\"")
        .doesNotContain("Your key is waiting in your vault");
  }

  @Test
  void databaseValuesAreEscaped() {
    String html = ReceiptEmailTemplate.html(
        receipt("delivered", "<script>alert(1)</script> & \"Deluxe\"", "javascript:alert(1)"), BRANDING);
    assertThat(html)
        .doesNotContain("<script>")
        .contains("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Deluxe&quot;")
        .doesNotContain("javascript:");
  }

  @Test
  void plainTextVersionCarriesTheSameReferences() {
    String text = ReceiptEmailTemplate.text(receipt("delivered", "Game", null), BRANDING);
    assertThat(text)
        .contains("INV-3f9a2c1e")
        .contains("ORD-3f9a2c1e")
        .contains("320027150501")
        .contains("Total paid:   USD 59.98")
        .contains("https://ezkey.lk/dashboard/buyer/keys")
        .contains("never send keys by email");
  }

  @Test
  void helpers() {
    assertThat(ReceiptEmailTemplate.money(new BigDecimal("1234.5"), "lkr")).isEqualTo("LKR 1,234.50");
    assertThat(ReceiptEmailTemplate.methodLabel("MASTER")).isEqualTo("Mastercard via PayHere");
    assertThat(ReceiptEmailTemplate.methodLabel(null)).isEqualTo("PayHere");
    assertThat(ReceiptEmailTemplate.absoluteUrl("//evil.example/x.png", "https://ezkey.lk")).isNull();
    assertThat(ReceiptEmailTemplate.absoluteUrl("https://cdn.example/x.png", "https://ezkey.lk"))
        .isEqualTo("https://cdn.example/x.png");
    assertThat(receipt("paid", "x", null).invoiceNumber()).isEqualTo("INV-3f9a2c1e");
    // Checkout charges the order total, so no service fee appears.
    assertThat(ReceiptEmailTemplate.serviceFee(receipt("paid", "x", null))).isEqualByComparingTo("0");
    // No configured logo URL falls back to the copy under the site's public/ folder.
    ReceiptEmailTemplate.Branding noLogo = new ReceiptEmailTemplate.Branding(
        "https://ezkey.lk", "EZKEY", "", "", ZoneId.of("Asia/Colombo"), " ");
    assertThat(ReceiptEmailTemplate.logoUrl(noLogo, "https://ezkey.lk"))
        .isEqualTo("https://ezkey.lk/images/email/ezkey-logo.png");
  }
}
