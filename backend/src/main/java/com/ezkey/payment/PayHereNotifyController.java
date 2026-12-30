package com.ezkey.payment;

import com.ezkey.seller.security.SellerRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * PayHere {@code notify_url}: {@code POST /api/webhooks/payhere}, form encoded, no user session.
 * Authenticity comes only from {@code md5sig} (see {@link PayHereNotifyService}).
 */
@RestController
@RequestMapping("/api/webhooks/payhere")
public class PayHereNotifyController {

  private final PayHereNotifyService service;
  private final SellerRateLimiter rateLimiter;

  public PayHereNotifyController(PayHereNotifyService service, SellerRateLimiter rateLimiter) {
    this.service = service;
    this.rateLimiter = rateLimiter;
  }

  @PostMapping(consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
  public ResponseEntity<String> notify(HttpServletRequest request) {
    String ip = clientIp(request);
    Map<String, String> params = new LinkedHashMap<>();
    request.getParameterMap().forEach((key, values) -> {
      if (values != null && values.length == 1 && key.length() <= 40) {
        params.put(key, values[0]);
      }
    });

    // Stop a sender that keeps posting forged notifications before doing any database work. The
    // address can be spoofed or shared (everything may arrive from the Next.js server), so a
    // correctly signed notification always gets through: forgeries must not block real payments.
    if (rateLimiter.isExhausted(SellerRateLimiter.Limit.PAYHERE_BAD_SIGNATURE, ip)
        && !service.isAuthentic(params)) {
      return ResponseEntity.status(429).body("Too many requests");
    }

    PayHereNotifyService.Result result = service.handle(params, ip);
    return switch (result) {
      case OK -> ResponseEntity.ok("OK");
      case NOT_CONFIGURED -> ResponseEntity.status(503).body("Not configured");
      case BAD_REQUEST -> {
        // Only rejected calls count towards the limit, so real notifications are never throttled.
        rateLimiter.tryAcquire(SellerRateLimiter.Limit.PAYHERE_BAD_SIGNATURE, ip);
        yield ResponseEntity.badRequest().body("Rejected");
      }
    };
  }

  /**
   * The caller's address. Behind the Next.js rewrite the direct peer is the Next.js server, so the
   * first X-Forwarded-For entry is used only when the peer is local.
   */
  static String clientIp(HttpServletRequest request) {
    String peer = request.getRemoteAddr();
    boolean localPeer = peer != null
        && (peer.startsWith("127.") || peer.equals("::1") || peer.equals("0:0:0:0:0:0:0:1"));
    String forwarded = request.getHeader("X-Forwarded-For");
    if (localPeer && forwarded != null && !forwarded.isBlank()) {
      return forwarded.split(",")[0].trim();
    }
    return peer == null ? "unknown" : peer;
  }
}
