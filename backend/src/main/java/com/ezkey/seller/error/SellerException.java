package com.ezkey.seller.error;

import java.util.Map;

/**
 * Error that maps straight to an HTTP status and the JSON body the Next.js seller routes return:
 * {@code {"error": message, "code": code}} plus optional {@code details}.
 *
 * <p>The message is sent to the browser, so it must never contain internal details (SQL, stack
 * traces, upstream responses).
 */
public class SellerException extends RuntimeException {

  private final int status;
  private final String code;
  private final transient Map<String, ?> details;

  public SellerException(int status, String code, String message) {
    this(status, code, message, null);
  }

  public SellerException(int status, String code, String message, Map<String, ?> details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  public int getStatus() {
    return status;
  }

  public String getCode() {
    return code;
  }

  public Map<String, ?> getDetails() {
    return details;
  }

  public static SellerException badRequest(String message) {
    return new SellerException(400, "BAD_REQUEST", message);
  }

  public static SellerException notFound(String message) {
    return new SellerException(404, "NOT_FOUND", message);
  }

  public static SellerException serverError(String message) {
    return new SellerException(500, "SERVER_ERROR", message);
  }
}
