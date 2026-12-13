package com.ezkey.delivery;

import com.ezkey.payment.BuyerAuthService;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.CrossSiteRequestGuard;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Buyer orders and delivered keys (reached through the Next.js rewrite of {@code /api/buyer/*}).
 *
 * <pre>
 *   GET /api/buyer/orders              own orders, no keys
 *   GET /api/buyer/keys                every delivered key / account, grouped by order
 *   GET /api/buyer/orders/{id}/keys    the delivered keys of one order
 *   POST /api/buyer/orders/{id}/confirm confirm receipt: releases escrow, completes the order
 * </pre>
 *
 * Responses that contain keys are never cached.
 */
@RestController
@RequestMapping("/api/buyer")
public class BuyerOrderController {

  private final BuyerAuthService auth;
  private final BuyerOrderService orders;
  private final CrossSiteRequestGuard crossSiteGuard;

  public BuyerOrderController(
      BuyerAuthService auth, BuyerOrderService orders, CrossSiteRequestGuard crossSiteGuard) {
    this.auth = auth;
    this.orders = orders;
    this.crossSiteGuard = crossSiteGuard;
  }

  @PostMapping("/orders/{orderId}/confirm")
  public Map<String, Object> confirm(
      @PathVariable String orderId, HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    if (!crossSiteGuard.isAllowed(request)) {
      throw new SellerException(403, "FORBIDDEN", "Cross-site request blocked.");
    }
    return Map.of("order", orders.confirmReceipt(auth.require(request), orderId));
  }

  @GetMapping("/orders")
  public Map<String, Object> list(HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return Map.of("orders", orders.orders(auth.require(request)));
  }

  @GetMapping("/keys")
  public Map<String, Object> keys(HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return Map.of("orders", orders.keys(auth.require(request), null));
  }

  @GetMapping("/orders/{orderId}/keys")
  public Map<String, Object> orderKeys(
      @PathVariable String orderId, HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return Map.of("orders", orders.keys(auth.require(request), orderId));
  }
}
