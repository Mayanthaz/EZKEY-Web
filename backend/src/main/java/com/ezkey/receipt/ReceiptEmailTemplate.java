package com.ezkey.receipt;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.Year;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;

/**
 * The payment receipt email (the "EZKEY payment invoice email" design): subject, HTML and a plain
 * text alternative. Email clients ignore flexbox, grid and external CSS, so the HTML is built from
 * tables with inline styles, 600 px wide. Every value from the database is HTML-escaped.
 */
public final class ReceiptEmailTemplate {

  /** Site links and the business details printed under "Issued by". */
  public record Branding(
      String siteUrl, String companyName, String companyAddress, String registrationNo,
      ZoneId zone, String logoUrl) {}

  private static final String ACCENT = "#6D28D9";
  /** The navbar's gamepad mark as a PNG (email apps do not show SVG), served from public/. */
  static final String LOGO_PATH = "/images/email/ezkey-logo.png";
  private static final String FONT = "Inter,'Segoe UI',Helvetica,Arial,sans-serif";
  private static final String MONO = "'SFMono-Regular',Menlo,Consolas,monospace";
  private static final DateTimeFormatter PAID_AT =
      DateTimeFormatter.ofPattern("d MMM yyyy, h:mm a z", Locale.ENGLISH);

  private static final Map<String, String> PLATFORMS = Map.of(
      "steam", "Steam", "epic", "Epic Games", "origin", "EA app", "uplay", "Ubisoft Connect",
      "gog", "GOG", "xbox", "Xbox", "playstation", "PlayStation", "nintendo", "Nintendo",
      "battle_net", "Battle.net", "other", "Other");

  private static final Map<String, String> METHODS = Map.ofEntries(
      Map.entry("VISA", "Visa"), Map.entry("MASTER", "Mastercard"), Map.entry("AMEX", "American Express"),
      Map.entry("EZCASH", "eZ Cash"), Map.entry("MCASH", "mCash"), Map.entry("GENIE", "Genie"),
      Map.entry("VISHWA", "Vishwa"), Map.entry("PAYAPP", "PayApp"), Map.entry("HNB", "HNB"),
      Map.entry("FRIMI", "FriMi"), Map.entry("TEST", "Test card"));

  private ReceiptEmailTemplate() {}

  public static String subject(PaymentReceipt r) {
    return "Your EZKEY receipt for order " + nz(r.orderNumber());
  }

  // ------------------------------------------------------------------ HTML

  public static String html(PaymentReceipt r, Branding b) {
    String site = trimSlash(b.siteUrl());
    String total = money(r.amountPaid(), r.currency());
    StringBuilder h = new StringBuilder(9000);

    h.append("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">")
        .append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
        .append("<meta name=\"color-scheme\" content=\"light\"><title>")
        .append(esc(subject(r))).append("</title></head>")
        .append("<body style=\"margin:0;padding:0;background:#EEF0F4;\">")
        // Preheader: the preview line inbox lists show next to the subject.
        .append("<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;\">")
        .append(esc("Payment of " + total + " received for " + nz(r.orderNumber()) + ". "
            + (r.delivered() ? "Your key is in your vault." : "Your order is being prepared.")))
        .append("</div>")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"background:#EEF0F4;\"><tr><td align=\"center\" style=\"padding:32px 12px 40px;\">")
        .append("<table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"width:600px;max-width:600px;background:#FFFFFF;border:1px solid #E4E4E7;")
        .append("border-radius:16px;font-family:").append(FONT).append(";color:#18181B;\">");

    // Header bar
    h.append("<tr><td style=\"background:#0E0B1A;padding:22px 32px;border-radius:16px 16px 0 0;\">")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>")
        .append("<td valign=\"middle\"><table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>")
        .append("<td valign=\"middle\" style=\"padding-right:10px;\"><img src=\"").append(esc(logoUrl(b, site)))
        .append("\" width=\"32\" height=\"32\" alt=\"\" style=\"display:block;width:32px;height:32px;border:0;\"></td>")
        .append("<td valign=\"middle\" style=\"font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#A78BFA;\">")
        .append("EZKEY</td></tr></table></td>")
        .append("<td align=\"right\" style=\"font-size:12px;font-weight:600;letter-spacing:0.06em;")
        .append("text-transform:uppercase;color:#C4B5FD;\">Payment receipt</td>")
        .append("</tr></table></td></tr>");

    // Confirmation
    h.append("<tr><td style=\"padding:36px 32px 28px;\">")
        .append("<div style=\"width:48px;height:48px;line-height:48px;border-radius:24px;background:#DCFCE7;")
        .append("color:#15803D;font-size:24px;font-weight:700;text-align:center;\">&#10003;</div>")
        .append("<h1 style=\"margin:16px 0 0;font-size:26px;line-height:1.25;font-weight:800;")
        .append("letter-spacing:-0.02em;color:#18181B;\">")
        .append(esc(greeting(r))).append(" Your payment went through.</h1>")
        .append("<p style=\"margin:12px 0 0;font-size:15px;line-height:1.6;color:#3F3F46;\">We received ")
        .append("<strong style=\"color:#18181B;\">").append(esc(total)).append("</strong> for your order. ")
        .append(r.delivered()
            ? "Your key has been delivered to your EZKEY vault and is ready to use."
            : "The seller is preparing it now.")
        .append("</p></td></tr>");

    // Details grid
    h.append("<tr><td style=\"padding:0 32px;\">")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"border:1px solid #E4E4E7;border-radius:12px;border-collapse:separate;\">");
    detailRow(h, "Invoice no.", mono(r.invoiceNumber()), "Order ID", mono(r.orderNumber()), true);
    detailRow(h, "Payment reference", mono(r.paymentReference()), "Date paid",
        esc(paidAt(r.paidAt(), b.zone())), true);
    detailRow(h, "Payment method", esc(methodLabel(r.gatewayMethod())), "Status",
        "<span style=\"display:inline-block;padding:2px 10px;border-radius:999px;background:#DCFCE7;"
            + "color:#166534;font-size:13px;font-weight:700;\">Paid</span>", false);
    h.append("</table></td></tr>");

    // What you bought
    h.append("<tr><td style=\"padding:28px 32px 0;\">")
        .append("<p style=\"margin:0 0 12px;font-size:13px;font-weight:700;letter-spacing:0.05em;")
        .append("text-transform:uppercase;color:#18181B;\">What you bought</p>")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"border-bottom:1px solid #E4E4E7;\"><tr>")
        .append("<td width=\"88\" valign=\"top\" style=\"padding:0 16px 20px 0;\">")
        .append(productImage(r, site))
        .append("</td><td valign=\"top\" style=\"padding:0 0 20px;\">")
        .append("<p style=\"margin:0;font-size:16px;line-height:1.35;font-weight:700;color:#18181B;\">")
        .append(esc(r.productTitle())).append("</p>")
        .append("<p style=\"margin:4px 0 0;font-size:13px;line-height:1.5;color:#52525B;\">")
        .append(esc(productLine(r))).append("</p>")
        .append("<p style=\"margin:4px 0 0;font-size:13px;line-height:1.5;color:#52525B;\">Sold by ")
        .append("<strong style=\"color:#3F3F46;\">").append(esc(r.sellerStoreName())).append("</strong></p>")
        .append("<p style=\"margin:8px 0 0;font-size:13px;color:#52525B;\">Qty ").append(r.quantity())
        .append(" &times; ").append(esc(money(r.unitPrice(), r.currency()))).append("</p>")
        .append("</td><td valign=\"top\" align=\"right\" style=\"padding:0 0 20px 12px;font-size:16px;")
        .append("font-weight:700;white-space:nowrap;\">").append(esc(money(r.lineTotal(), r.currency())))
        .append("</td></tr></table>");

    // Totals
    h.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"font-size:14px;color:#3F3F46;\">")
        .append("<tr><td style=\"padding:16px 0 0;\">Subtotal</td><td align=\"right\" style=\"padding:16px 0 0;\">")
        .append(esc(money(r.lineTotal(), r.currency()))).append("</td></tr>")
        .append("<tr><td style=\"padding:8px 0 0;\">Service fee</td><td align=\"right\" style=\"padding:8px 0 0;\">")
        .append(esc(money(serviceFee(r), r.currency()))).append("</td></tr>")
        .append("<tr><td style=\"padding:12px 0 0;border-top:2px solid #18181B;font-size:15px;font-weight:700;")
        .append("color:#18181B;\">Total paid</td><td align=\"right\" style=\"padding:12px 0 0;border-top:2px solid #18181B;")
        .append("font-size:22px;font-weight:800;color:#18181B;white-space:nowrap;\">").append(esc(total))
        .append("</td></tr></table></td></tr>");

    // Delivery
    String vaultUrl = site + "/dashboard/buyer/keys";
    String ordersUrl = site + "/dashboard/buyer/orders";
    h.append("<tr><td style=\"padding:28px 32px 0;\">")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"background:#F5F3FF;border-radius:12px;\"><tr><td style=\"padding:22px 24px;\">")
        .append("<p style=\"margin:0;font-size:16px;font-weight:700;color:#2E1065;\">")
        .append(r.delivered() ? "Your key is waiting in your vault" : "Your order is being prepared")
        .append("</p><p style=\"margin:6px 0 16px;font-size:14px;line-height:1.55;color:#3F3F46;\">")
        .append(r.delivered()
            ? "For your security we never send keys by email. Sign in to reveal and copy it."
            : "It will appear in your key vault as soon as the seller delivers it. "
                + "For your security we never send keys by email.")
        .append("</p>")
        .append(button(r.delivered() ? vaultUrl : ordersUrl, r.delivered() ? "View my key" : "Track my order"))
        .append("</td></tr></table></td></tr>");

    // Escrow
    h.append("<tr><td style=\"padding:20px 32px 0;\">")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"border:1px solid #E4E4E7;border-radius:12px;\"><tr>")
        .append("<td style=\"padding:16px 18px;font-size:13px;line-height:1.55;color:#3F3F46;\">")
        .append("<strong style=\"color:#18181B;\">Protected by EZKEY escrow.</strong> The seller is paid only ")
        .append("after you confirm the key works. If something is wrong, open a dispute from your ")
        .append("<a href=\"").append(esc(ordersUrl)).append("\" style=\"color:").append(ACCENT)
        .append(";\">order page</a> before you confirm.</td></tr></table></td></tr>");

    // Billed to / Issued by
    h.append("<tr><td style=\"padding:28px 32px 32px;\">")
        .append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
        .append("style=\"font-size:13px;line-height:1.6;color:#3F3F46;\"><tr>")
        .append("<td width=\"50%\" valign=\"top\" style=\"padding-right:12px;\">").append(label("Billed to"))
        .append("<p style=\"margin:0;font-weight:600;color:#18181B;\">").append(esc(r.buyerName())).append("</p>")
        .append("<p style=\"margin:0;\">").append(esc(r.buyerEmail())).append("</p></td>")
        .append("<td width=\"50%\" valign=\"top\" style=\"padding-left:12px;\">").append(label("Issued by"))
        .append("<p style=\"margin:0;font-weight:600;color:#18181B;\">").append(esc(b.companyName())).append("</p>");
    if (!isBlank(b.companyAddress())) {
      h.append("<p style=\"margin:0;\">").append(esc(b.companyAddress())).append("</p>");
    }
    if (!isBlank(b.registrationNo())) {
      h.append("<p style=\"margin:0;\">Reg. no. ").append(esc(b.registrationNo())).append("</p>");
    }
    h.append("</td></tr></table></td></tr>");

    // Footer
    h.append("<tr><td style=\"padding:24px 32px;background:#FAFAFA;border-top:1px solid #E4E4E7;")
        .append("border-radius:0 0 16px 16px;font-size:12px;line-height:1.6;color:#52525B;\">")
        .append("<p style=\"margin:0 0 10px;\">Questions about this order? Reply to this email and quote order ")
        .append(esc(nz(r.orderNumber()))).append(".</p>")
        .append("<p style=\"margin:0 0 10px;\">")
        .append(link(ordersUrl, "My orders")).append(" &middot; ")
        .append(link(vaultUrl, "Key vault")).append(" &middot; ")
        .append(link(site + "/dashboard/buyer/disputes", "Disputes")).append("</p>")
        .append("<p style=\"margin:0;\">You received this receipt because you bought on EZKEY with ")
        .append(esc(r.buyerEmail())).append(". &copy; ").append(Year.now(b.zone()).getValue()).append(' ')
        .append(esc(b.companyName())).append(".</p></td></tr>");

    h.append("</table></td></tr></table></body></html>");
    return h.toString();
  }

  // ------------------------------------------------------------------ plain text

  public static String text(PaymentReceipt r, Branding b) {
    String site = trimSlash(b.siteUrl());
    String nl = "\n";
    StringBuilder t = new StringBuilder(1500);
    t.append("EZKEY payment receipt").append(nl).append(nl)
        .append(greeting(r)).append(" Your payment went through.").append(nl)
        .append("We received ").append(money(r.amountPaid(), r.currency())).append(" for your order.").append(nl).append(nl)
        .append("Invoice no.:        ").append(r.invoiceNumber()).append(nl)
        .append("Order ID:           ").append(nz(r.orderNumber())).append(nl)
        .append("Payment reference:  ").append(nz(r.paymentReference())).append(nl)
        .append("Date paid:          ").append(paidAt(r.paidAt(), b.zone())).append(nl)
        .append("Payment method:     ").append(methodLabel(r.gatewayMethod())).append(nl)
        .append("Status:             Paid").append(nl).append(nl)
        .append("WHAT YOU BOUGHT").append(nl)
        .append(nz(r.productTitle())).append(nl)
        .append(productLine(r)).append(nl)
        .append("Sold by ").append(nz(r.sellerStoreName())).append(nl)
        .append("Qty ").append(r.quantity()).append(" x ").append(money(r.unitPrice(), r.currency()))
        .append(" = ").append(money(r.lineTotal(), r.currency())).append(nl).append(nl)
        .append("Subtotal:     ").append(money(r.lineTotal(), r.currency())).append(nl)
        .append("Service fee:  ").append(money(serviceFee(r), r.currency())).append(nl)
        .append("Total paid:   ").append(money(r.amountPaid(), r.currency())).append(nl).append(nl);
    if (r.delivered()) {
      t.append("Your key is waiting in your vault: ").append(site).append("/dashboard/buyer/keys").append(nl);
    } else {
      t.append("Your order is being prepared. Track it: ").append(site).append("/dashboard/buyer/orders").append(nl);
    }
    t.append("For your security we never send keys by email.").append(nl).append(nl)
        .append("Protected by EZKEY escrow: the seller is paid only after you confirm the key works. ")
        .append("If something is wrong, open a dispute from your order page before you confirm.").append(nl).append(nl)
        .append("Billed to: ").append(nz(r.buyerName())).append(" <").append(nz(r.buyerEmail())).append('>').append(nl)
        .append("Issued by: ").append(b.companyName());
    if (!isBlank(b.companyAddress())) {
      t.append(", ").append(b.companyAddress());
    }
    if (!isBlank(b.registrationNo())) {
      t.append(" (Reg. no. ").append(b.registrationNo()).append(')');
    }
    t.append(nl).append(nl)
        .append("Questions? Reply to this email and quote order ").append(nz(r.orderNumber())).append('.').append(nl);
    return t.toString();
  }

  // ------------------------------------------------------------------ pieces

  private static void detailRow(
      StringBuilder h, String l1, String v1Html, String l2, String v2Html, boolean border) {
    String bottom = border ? "border-bottom:1px solid #E4E4E7;" : "";
    h.append("<tr><td width=\"50%\" valign=\"top\" style=\"padding:14px 16px;").append(bottom)
        .append("border-right:1px solid #E4E4E7;\">").append(label(l1))
        .append("<p style=\"margin:0;font-size:14px;font-weight:600;color:#18181B;\">").append(v1Html).append("</p></td>")
        .append("<td width=\"50%\" valign=\"top\" style=\"padding:14px 16px;").append(bottom).append("\">")
        .append(label(l2))
        .append("<p style=\"margin:0;font-size:14px;font-weight:600;color:#18181B;\">").append(v2Html).append("</p></td></tr>");
  }

  private static String label(String text) {
    return "<p style=\"margin:0 0 4px;font-size:11px;font-weight:600;letter-spacing:0.05em;"
        + "text-transform:uppercase;color:#52525B;\">" + esc(text) + "</p>";
  }

  private static String mono(String value) {
    return "<span style=\"font-family:" + MONO + ";\">" + esc(nz(value)) + "</span>";
  }

  private static String button(String href, String text) {
    return "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>"
        + "<td style=\"border-radius:10px;background:" + ACCENT + ";\">"
        + "<a href=\"" + esc(href) + "\" style=\"display:inline-block;padding:13px 24px;font-size:15px;"
        + "font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;\">" + esc(text) + "</a>"
        + "</td></tr></table>";
  }

  private static String link(String href, String text) {
    return "<a href=\"" + esc(href) + "\" style=\"color:" + ACCENT + ";\">" + esc(text) + "</a>";
  }

  /** The listing's photo; a tinted tile with the platform's initial when it has none. */
  private static String productImage(PaymentReceipt r, String site) {
    String url = absoluteUrl(r.productImageUrl(), site);
    if (url != null) {
      return "<img src=\"" + esc(url) + "\" width=\"88\" height=\"88\" alt=\"" + esc(r.productTitle())
          + "\" style=\"display:block;width:88px;height:88px;border-radius:10px;object-fit:cover;"
          + "border:0;background:#EDE9FE;\">";
    }
    String initial = platformLabel(r.platform()).substring(0, 1);
    return "<div style=\"width:88px;height:88px;line-height:88px;border-radius:10px;background:#EDE9FE;"
        + "color:#5B21B6;font-size:32px;font-weight:800;text-align:center;\">" + esc(initial) + "</div>";
  }

  /** The configured absolute logo URL, or the copy under the site's public/ folder. */
  static String logoUrl(Branding b, String site) {
    String configured = b.logoUrl() == null ? "" : b.logoUrl().trim();
    return configured.isEmpty() ? site + LOGO_PATH : configured;
  }

  static String absoluteUrl(String value, String site) {
    if (isBlank(value)) {
      return null;
    }
    String v = value.trim();
    if (v.startsWith("https://") || v.startsWith("http://")) {
      return v;
    }
    if (v.startsWith("/") && !v.startsWith("//")) {
      return site + v;
    }
    return null;
  }

  static String greeting(PaymentReceipt r) {
    String name = isBlank(r.buyerName()) ? "" : r.buyerName().trim().split("\\s+")[0];
    return name.isEmpty() ? "Thanks for your order." : "Thanks, " + name + ".";
  }

  static String productLine(PaymentReceipt r) {
    StringBuilder line = new StringBuilder("Platform: ").append(platformLabel(r.platform()));
    if (!isBlank(r.region())) {
      line.append(" (").append("global".equalsIgnoreCase(r.region()) ? "Global" : r.region()).append(')');
    }
    line.append(" · ").append(switch (nz(r.deliveryType())) {
      case "manual" -> "Delivered by the seller";
      case "service" -> "Service";
      default -> "Instant delivery";
    });
    return line.toString();
  }

  static String platformLabel(String platform) {
    return PLATFORMS.getOrDefault(platform == null ? "other" : platform, "Other");
  }

  static String methodLabel(String gatewayMethod) {
    if (isBlank(gatewayMethod)) {
      return "PayHere";
    }
    String key = gatewayMethod.trim().toUpperCase(Locale.ROOT);
    if ("EZKEY_BALANCE".equals(key)) {
      return "EZKEY balance";
    }
    return METHODS.getOrDefault(key, gatewayMethod.trim()) + " via PayHere";
  }

  /** What the buyer paid on top of the items (0 today: checkout charges the order total). */
  static BigDecimal serviceFee(PaymentReceipt r) {
    if (r.amountPaid() == null || r.lineTotal() == null) {
      return BigDecimal.ZERO;
    }
    BigDecimal fee = r.amountPaid().subtract(r.lineTotal());
    return fee.signum() > 0 ? fee : BigDecimal.ZERO;
  }

  static String money(BigDecimal amount, String currency) {
    BigDecimal value = amount == null ? BigDecimal.ZERO : amount.setScale(2, RoundingMode.HALF_UP);
    return (isBlank(currency) ? "USD" : currency.toUpperCase(Locale.ROOT)) + " "
        + String.format(Locale.US, "%,.2f", value);
  }

  static String paidAt(Instant paidAt, ZoneId zone) {
    return paidAt == null ? "" : PAID_AT.format(paidAt.atZone(zone));
  }

  static String esc(String value) {
    if (value == null) {
      return "";
    }
    StringBuilder out = new StringBuilder(value.length() + 16);
    for (char c : value.toCharArray()) {
      switch (c) {
        case '&' -> out.append("&amp;");
        case '<' -> out.append("&lt;");
        case '>' -> out.append("&gt;");
        case '"' -> out.append("&quot;");
        case '\'' -> out.append("&#39;");
        default -> out.append(c);
      }
    }
    return out.toString();
  }

  private static String trimSlash(String url) {
    String u = url == null ? "" : url.trim();
    return u.endsWith("/") ? u.substring(0, u.length() - 1) : u;
  }

  private static String nz(String value) {
    return value == null ? "" : value;
  }

  private static boolean isBlank(String value) {
    return value == null || value.isBlank();
  }
}
