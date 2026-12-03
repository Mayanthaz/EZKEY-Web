package com.ezkey.seller.security;

import com.ezkey.seller.auth.SellerUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.StringJoiner;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Security audit trail for sensitive seller actions (payout requests, keys added, orders
 * delivered, settings changed). Written to the application log under the logger
 * {@code com.ezkey.seller.audit}, so it can be routed to its own file without a database change.
 *
 * <p>Callers must never pass secrets in {@code details}: no game keys, bank details or tokens.
 * Counts, ids and amounts only.
 */
@Component
public class SellerAuditLogger {

  private static final Logger audit = LoggerFactory.getLogger("com.ezkey.seller.audit");

  public void record(
      SellerUser seller,
      String action,
      String targetType,
      String targetId,
      Map<String, ?> details,
      HttpServletRequest request) {
    StringJoiner line = new StringJoiner(" ");
    line.add("action=" + clean(action));
    line.add("seller=" + clean(seller == null ? null : seller.id()));
    line.add("target=" + clean(targetType) + ":" + clean(targetId));
    if (details != null) {
      details.forEach((k, v) -> line.add(clean(k) + "=" + clean(v == null ? null : v.toString())));
    }
    line.add("ip=" + clean(request == null ? null : clientIp(request)));
    audit.info(line.toString());
  }

  /** First hop of {@code X-Forwarded-For} (set by the Next.js proxy), else the socket address. */
  public static String clientIp(HttpServletRequest request) {
    String forwarded = request.getHeader("X-Forwarded-For");
    if (forwarded != null && !forwarded.isBlank()) {
      return forwarded.split(",")[0].trim();
    }
    return request.getRemoteAddr();
  }

  /** Stops log injection: no line breaks or spaces inside a value, and a bounded length. */
  static String clean(String value) {
    if (value == null) {
      return "-";
    }
    String v = value.replaceAll("[\\r\\n\\t ]+", "_");
    return v.length() > 200 ? v.substring(0, 200) + "..." : v;
  }
}
