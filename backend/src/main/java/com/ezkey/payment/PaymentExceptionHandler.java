package com.ezkey.payment;

import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.RateLimitedException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * Errors from the checkout, PayHere and buyer order controllers, as
 * {@code {"error", "code"[, "details"]}}.
 * Internal details are only logged, never returned.
 */
@RestControllerAdvice(basePackages = {"com.ezkey.payment", "com.ezkey.delivery"})
public class PaymentExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(PaymentExceptionHandler.class);

  @ExceptionHandler(SellerException.class)
  public ResponseEntity<Map<String, Object>> handleKnown(SellerException e) {
    ResponseEntity.BodyBuilder builder =
        ResponseEntity.status(e.getStatus()).header(HttpHeaders.CACHE_CONTROL, "no-store");
    if (e instanceof RateLimitedException limited) {
      builder.header(HttpHeaders.RETRY_AFTER, String.valueOf(limited.getRetryAfterSeconds()));
    }
    return builder.body(body(e.getMessage(), e.getCode(), null));
  }

  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<Map<String, Object>> handleInvalid(MethodArgumentNotValidException e) {
    Map<String, List<String>> details = new LinkedHashMap<>();
    for (FieldError error : e.getBindingResult().getFieldErrors()) {
      details.computeIfAbsent(snake(error.getField()), k -> new java.util.ArrayList<>())
          .add(error.getDefaultMessage());
    }
    return ResponseEntity.badRequest().body(body("Validation failed", "VALIDATION_ERROR", details));
  }

  @ExceptionHandler(HttpMessageNotReadableException.class)
  public ResponseEntity<Map<String, Object>> handleUnreadable(HttpMessageNotReadableException e) {
    return ResponseEntity.badRequest().body(body("Malformed request body", "BAD_REQUEST", null));
  }

  @ExceptionHandler(Exception.class)
  public ResponseEntity<Map<String, Object>> handleOther(Exception e) {
    if (e instanceof ErrorResponse springError && springError.getStatusCode().value() < 500) {
      int status = springError.getStatusCode().value();
      return ResponseEntity.status(status)
          .body(body(status == 404 ? "Not found" : HttpStatus.valueOf(status).getReasonPhrase(),
              status == 404 ? "NOT_FOUND" : "BAD_REQUEST", null));
    }
    log.error("Unhandled payment API error", e);
    return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
        .header(HttpHeaders.CACHE_CONTROL, "no-store")
        .body(body("Internal server error", "SERVER_ERROR", null));
  }

  private static String snake(String field) {
    return field.replaceAll("([a-z])([A-Z])", "$1_$2").toLowerCase(java.util.Locale.ROOT);
  }

  private static Map<String, Object> body(String error, String code, Object details) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("error", error);
    if (details != null) {
      out.put("details", details);
    }
    out.put("code", code);
    return out;
  }
}
