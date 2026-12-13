package com.ezkey.payment;

import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.CrossSiteRequestGuard;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Buyer checkout API (reached through the Next.js rewrite of {@code /api/checkout/*}).
 *
 * <pre>
 *   POST /api/checkout/payhere              start a PayHere payment, returns the signed form
 *   POST /api/checkout/balance              pay from the EZKEY balance (instant, no gateway)
 *   GET  /api/checkout/orders/{id}          own order + payment status (return page)
 *   POST /api/checkout/orders/{id}/cancel   give up an unpaid order (cancel page)
 *   POST /api/checkout/topup                add funds: start a PayHere top-up
 *   GET  /api/checkout/topups/{id}          own top-up status (return page)
 *   POST /api/checkout/topups/{id}/cancel   give up an unfinished top-up (cancel page)
 * </pre>
 */
@RestController
@RequestMapping("/api/checkout")
public class CheckoutController {

  private final BuyerAuthService auth;
  private final CheckoutService checkout;
  private final WalletTopUpService topUps;
  private final CrossSiteRequestGuard crossSiteGuard;

  public CheckoutController(
      BuyerAuthService auth,
      CheckoutService checkout,
      WalletTopUpService topUps,
      CrossSiteRequestGuard crossSiteGuard) {
    this.auth = auth;
    this.checkout = checkout;
    this.topUps = topUps;
    this.crossSiteGuard = crossSiteGuard;
  }

  @PostMapping("/payhere")
  public Map<String, Object> start(
      @Valid @RequestBody CheckoutRequest body,
      HttpServletRequest request,
      HttpServletResponse response) {
    guard(request, response);
    return checkout.start(auth.require(request), body);
  }

  @PostMapping("/balance")
  public Map<String, Object> payWithBalance(
      @Valid @RequestBody BalanceCheckoutRequest body,
      HttpServletRequest request,
      HttpServletResponse response) {
    guard(request, response);
    return checkout.payWithBalance(auth.require(request), body);
  }

  @GetMapping("/orders/{orderId}")
  public Map<String, Object> status(
      @PathVariable String orderId, HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return checkout.status(auth.require(request), orderId);
  }

  @PostMapping("/orders/{orderId}/cancel")
  public Map<String, Object> cancel(
      @PathVariable String orderId, HttpServletRequest request, HttpServletResponse response) {
    guard(request, response);
    return checkout.cancel(auth.require(request), orderId);
  }

  @PostMapping("/topup")
  public Map<String, Object> startTopUp(
      @Valid @RequestBody TopUpRequest body,
      HttpServletRequest request,
      HttpServletResponse response) {
    guard(request, response);
    return topUps.start(auth.require(request), body);
  }

  @GetMapping("/topups/{topUpId}")
  public Map<String, Object> topUpStatus(
      @PathVariable String topUpId, HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return topUps.status(auth.require(request), topUpId);
  }

  @PostMapping("/topups/{topUpId}/cancel")
  public Map<String, Object> cancelTopUp(
      @PathVariable String topUpId, HttpServletRequest request, HttpServletResponse response) {
    guard(request, response);
    return topUps.cancel(auth.require(request), topUpId);
  }

  private void guard(HttpServletRequest request, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    if (!crossSiteGuard.isAllowed(request)) {
      throw new SellerException(403, "FORBIDDEN", "Cross-site request blocked.");
    }
  }
}
