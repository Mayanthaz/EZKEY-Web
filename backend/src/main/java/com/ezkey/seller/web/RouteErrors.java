package com.ezkey.seller.web;

import com.ezkey.seller.error.SellerException;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Gives each route the same server-error message its TypeScript version returned ("Failed to
 * fetch listings", ...). Client errors (4xx, including 503 "not configured") pass through.
 */
final class RouteErrors {

  private static final Logger log = LoggerFactory.getLogger(RouteErrors.class);

  private RouteErrors() {}

  static <T> T orServerError(String message, Supplier<T> action) {
    return orError(500, "SERVER_ERROR", message, action);
  }

  static <T> T orError(int status, String code, String message, Supplier<T> action) {
    try {
      return action.get();
    } catch (SellerException e) {
      if (e.getStatus() < 500 || e.getStatus() == 503) {
        throw e;
      }
      log.error("{}: {}", message, e.getMessage());
      throw new SellerException(status, code, message);
    } catch (RuntimeException e) {
      log.error(message, e);
      throw new SellerException(status, code, message);
    }
  }
}
