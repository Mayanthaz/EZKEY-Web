package com.ezkey.seller.web;

import static com.ezkey.seller.web.RouteErrors.orError;
import static com.ezkey.seller.web.RouteErrors.orServerError;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.dto.PayoutRequest;
import com.ezkey.seller.dto.SellerSettingsRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.SellerAuditLogger;
import com.ezkey.seller.security.SellerRateLimiter;
import com.ezkey.seller.service.SellerFinanceService;
import com.ezkey.seller.service.SellerListingService;
import com.ezkey.seller.service.SellerNotificationService;
import com.ezkey.seller.service.SellerOrderService;
import com.ezkey.seller.service.SellerSettingsService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Ports of {@code app/api/seller/stats}, {@code payouts}, {@code settings} and
 * {@code notifications} routes. Same paths, status codes and JSON.
 */
@RestController
@RequestMapping("/api/seller")
public class SellerAccountController {

  private final SellerFinanceService finance;
  private final SellerOrderService orders;
  private final SellerListingService listings;
  private final SellerSettingsService settings;
  private final SellerNotificationService notifications;
  private final SellerRateLimiter rateLimiter;
  private final SellerAuditLogger audit;

  public SellerAccountController(
      SellerFinanceService finance,
      SellerOrderService orders,
      SellerListingService listings,
      SellerSettingsService settings,
      SellerNotificationService notifications,
      SellerRateLimiter rateLimiter,
      SellerAuditLogger audit) {
    this.finance = finance;
    this.orders = orders;
    this.listings = listings;
    this.settings = settings;
    this.notifications = notifications;
    this.rateLimiter = rateLimiter;
    this.audit = audit;
  }

  // ---------------------------------------------------------------- stats

  @GetMapping("/stats")
  public Map<String, Object> stats(SellerUser seller) {
    return orServerError("Failed to fetch dashboard statistics", () -> {
      List<Map<String, Object>> sellerOrders = orders.list(seller.id(), null);
      long active = listings.list(seller.id()).stream()
          .filter(l -> "active".equals(l.get("status")))
          .count();
      Map<String, Object> out = new LinkedHashMap<>();
      out.put("success", true);
      out.putAll(finance.stats(seller.id(), sellerOrders, active));
      return out;
    });
  }

  // ---------------------------------------------------------------- payouts

  @GetMapping("/payouts")
  public Map<String, Object> payouts(SellerUser seller) {
    return orServerError("Failed to fetch payout records", () -> {
      Map<String, Object> out = new LinkedHashMap<>();
      out.put("success", true);
      out.putAll(finance.payouts(seller.id()));
      return out;
    });
  }

  @PostMapping("/payouts")
  public Map<String, Object> requestPayout(
      SellerUser seller, @Valid @RequestBody PayoutRequest body, HttpServletRequest request) {
    rateLimiter.check(SellerRateLimiter.Limit.PAYOUT, seller.id());
    // Like the TypeScript route, failures are reported as 400 BAD_REQUEST.
    Map<String, Object> payout =
        orError(400, "BAD_REQUEST", "Failed to process payout request",
            () -> finance.requestPayout(seller.id(), body));
    audit.record(seller, "payout.requested", "withdrawal", (String) payout.get("id"),
        Map.of("amount", payout.get("amount"), "method", body.method()), request);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("message", String.format("Payout request for $%.2f submitted successfully",
        payout.get("amount")));
    out.put("payout", payout);
    return out;
  }

  // ---------------------------------------------------------------- settings

  @GetMapping("/settings")
  public Map<String, Object> getSettings(SellerUser seller) {
    return SellerListingController.ok("settings",
        orServerError("Failed to fetch store settings", () -> settings.get(seller)));
  }

  @PutMapping("/settings")
  public Map<String, Object> updateSettings(
      SellerUser seller, @Valid @RequestBody SellerSettingsRequest body, HttpServletRequest request) {
    Map<String, Object> updated =
        orServerError("Failed to update store settings", () -> settings.update(seller, body));
    audit.record(seller, "settings.updated", "vendor_details", seller.id(),
        Map.of("payout_method", body.payoutMethod()), request);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("message", "Store settings updated successfully");
    out.put("settings", updated);
    return out;
  }

  // ---------------------------------------------------------------- notifications

  @GetMapping("/notifications")
  public Map<String, Object> notifications(SellerUser seller) {
    return SellerListingController.ok("notifications",
        orServerError("Failed to fetch notifications", () -> notifications.list(seller.id())));
  }

  @PutMapping("/notifications")
  public Map<String, Object> markRead(SellerUser seller, @RequestBody Map<String, Object> body) {
    Object id = body == null ? null : body.get("id");
    if (!(id instanceof String notificationId) || notificationId.isBlank()) {
      throw SellerException.badRequest("Notification ID required");
    }
    orServerError("Failed to update notification",
        () -> notifications.markRead(seller.id(), notificationId));
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("message", "Marked as read");
    return out;
  }
}
