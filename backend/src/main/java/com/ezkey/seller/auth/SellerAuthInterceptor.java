package com.ezkey.seller.auth;

import com.ezkey.seller.security.CrossSiteRequestGuard;
import com.ezkey.seller.security.SellerRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * Gate for every {@code /api/seller/**} route (registered in {@code WebConfig}). In order:
 *
 * <ol>
 *   <li>State-changing requests must not come from another site ({@link CrossSiteRequestGuard}).
 *   <li>The caller must be signed in and have seller access ({@link SellerAuthService}).
 *   <li>A general per-seller rate limit.
 * </ol>
 *
 * Error responses are byte-for-byte the ones {@code requireSellerAuth()} returned, so the frontend
 * needs no change. Controllers receive the caller as a {@link SellerUser} parameter.
 */
@Component
public class SellerAuthInterceptor implements HandlerInterceptor {

  private static final Logger log = LoggerFactory.getLogger(SellerAuthInterceptor.class);

  public static final String ATTR_SELLER = "ezkeySellerUser";

  private final SellerAuthService auth;
  private final CrossSiteRequestGuard crossSiteGuard;
  private final SellerRateLimiter rateLimiter;

  public SellerAuthInterceptor(
      SellerAuthService auth, CrossSiteRequestGuard crossSiteGuard, SellerRateLimiter rateLimiter) {
    this.auth = auth;
    this.crossSiteGuard = crossSiteGuard;
    this.rateLimiter = rateLimiter;
  }

  @Override
  public boolean preHandle(
      HttpServletRequest request, HttpServletResponse response, Object handler) throws IOException {
    if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
      return true;
    }
    // Seller data is private: never let a browser or proxy cache it.
    response.setHeader("Cache-Control", "no-store");

    if (isStateChanging(request) && !crossSiteGuard.isAllowed(request)) {
      reject(response, 403, "Cross-site request blocked.", "FORBIDDEN");
      return false;
    }

    SellerAuthService.Result result;
    try {
      result = auth.authenticate(request.getHeader("Authorization"), request.getHeader("Cookie"));
    } catch (Exception e) {
      log.error("Seller auth check failed: {}", e.toString());
      reject(response, 500, "Internal authentication error", "SERVER_ERROR");
      return false;
    }

    switch (result.outcome()) {
      case UNAUTHENTICATED -> {
        reject(response, 401, "Authentication required", "UNAUTHORIZED");
        return false;
      }
      case FORBIDDEN -> {
        reject(response, 403,
            "Seller access required. Please complete seller verification.", "FORBIDDEN");
        return false;
      }
      default -> {
        // OK
      }
    }

    long retryAfter = rateLimiter.tryAcquire(SellerRateLimiter.Limit.GENERAL, result.user().id());
    if (retryAfter > 0) {
      response.setHeader("Retry-After", String.valueOf(retryAfter));
      reject(response, 429, "Too many requests. Please try again later.", "RATE_LIMITED");
      return false;
    }

    request.setAttribute(ATTR_SELLER, result.user());
    return true;
  }

  public static boolean isStateChanging(HttpServletRequest request) {
    String method = request.getMethod();
    return !("GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method));
  }

  /** Messages are fixed strings (no user input), so they are safe to write without escaping. */
  private static void reject(HttpServletResponse response, int status, String message, String code)
      throws IOException {
    response.setStatus(status);
    response.setContentType("application/json");
    response.setCharacterEncoding("UTF-8");
    response.getWriter().write("{\"error\":\"" + message + "\",\"code\":\"" + code + "\"}");
  }
}
