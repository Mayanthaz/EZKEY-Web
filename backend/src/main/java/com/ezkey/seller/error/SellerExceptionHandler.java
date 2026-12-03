package com.ezkey.seller.error;

import com.ezkey.seller.security.RateLimitedException;
import com.fasterxml.jackson.databind.JsonMappingException;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import java.util.ArrayList;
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
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;

/**
 * Turns every error raised by a seller controller into the JSON shape the Next.js seller routes
 * return, so the unchanged frontend keeps working:
 *
 * <pre>
 *   {"error": "...", "code": "..."}                                  // most errors
 *   {"error": "Validation failed", "details": {field: [msg]}, "code": "VALIDATION_ERROR"}
 * </pre>
 *
 * {@code details} matches zod's {@code error.flatten().fieldErrors}: top-level snake_case field
 * names mapped to a list of messages. Unexpected errors are logged and answered with a generic
 * message; internal details never reach the browser.
 */
@RestControllerAdvice(basePackages = "com.ezkey.seller")
public class SellerExceptionHandler {

  private static final Logger log = LoggerFactory.getLogger(SellerExceptionHandler.class);

  @ExceptionHandler(SellerException.class)
  public ResponseEntity<Map<String, Object>> handleSeller(SellerException e) {
    ResponseEntity.BodyBuilder builder = ResponseEntity.status(e.getStatus());
    builder.header(HttpHeaders.CACHE_CONTROL, "no-store");
    if (e instanceof RateLimitedException limited) {
      builder.header(HttpHeaders.RETRY_AFTER, String.valueOf(limited.getRetryAfterSeconds()));
    }
    return builder.body(body(e.getMessage(), e.getCode(), e.getDetails()));
  }

  /** {@code @Valid @RequestBody} failures. */
  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<Map<String, Object>> handleInvalidBody(MethodArgumentNotValidException e) {
    Map<String, List<String>> details = new LinkedHashMap<>();
    for (FieldError error : e.getBindingResult().getFieldErrors()) {
      addDetail(details, error.getField(), error.getDefaultMessage());
    }
    e.getBindingResult().getGlobalErrors()
        .forEach(error -> addDetail(details, "_form", error.getDefaultMessage()));
    return validationFailed(details);
  }

  /** Constraint failures on individual parameters (for example a path variable). */
  @ExceptionHandler(ConstraintViolationException.class)
  public ResponseEntity<Map<String, Object>> handleConstraint(ConstraintViolationException e) {
    Map<String, List<String>> details = new LinkedHashMap<>();
    for (ConstraintViolation<?> violation : e.getConstraintViolations()) {
      String path = violation.getPropertyPath().toString();
      int lastDot = path.lastIndexOf('.');
      addDetail(details, lastDot >= 0 ? path.substring(lastDot + 1) : path, violation.getMessage());
    }
    return validationFailed(details);
  }

  /**
   * Body is not valid JSON, or a field has the wrong type (for example {@code "price": "abc"}).
   * Wrong types are reported per field, like zod does.
   */
  @ExceptionHandler(HttpMessageNotReadableException.class)
  public ResponseEntity<Map<String, Object>> handleUnreadable(HttpMessageNotReadableException e) {
    if (e.getCause() instanceof JsonMappingException mapping && !mapping.getPath().isEmpty()) {
      String field = mapping.getPath().get(0).getFieldName();
      if (field != null) {
        Map<String, List<String>> details = new LinkedHashMap<>();
        addDetail(details, field, "Invalid value");
        return validationFailed(details);
      }
    }
    return ResponseEntity.badRequest().body(body("Malformed request body", "BAD_REQUEST", null));
  }

  /** Upload larger than 5 MB (rejected while reading the request). */
  @ExceptionHandler(MaxUploadSizeExceededException.class)
  public ResponseEntity<Map<String, Object>> handleTooLarge(MaxUploadSizeExceededException e) {
    return ResponseEntity.badRequest()
        .body(body("File size exceeds the 5MB limit", "FILE_TOO_LARGE", null));
  }

  /** Not a multipart request, or a broken one. */
  @ExceptionHandler(MultipartException.class)
  public ResponseEntity<Map<String, Object>> handleMultipart(MultipartException e) {
    return ResponseEntity.badRequest().body(body("No file provided", "BAD_REQUEST", null));
  }

  @ExceptionHandler(Exception.class)
  public ResponseEntity<Map<String, Object>> handleOther(Exception e) {
    // Spring's own HTTP errors (405 method not allowed, 415, missing parameter, ...) keep their
    // status but get the seller JSON shape.
    if (e instanceof ErrorResponse springError && springError.getStatusCode().value() < 500) {
      int status = springError.getStatusCode().value();
      String message = status == 404 ? "Not found" : HttpStatus.valueOf(status).getReasonPhrase();
      return ResponseEntity.status(status)
          .body(body(message, status == 404 ? "NOT_FOUND" : "BAD_REQUEST", null));
    }
    log.error("Unhandled seller API error", e);
    return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
        .header(HttpHeaders.CACHE_CONTROL, "no-store")
        .body(body("Internal server error", "SERVER_ERROR", null));
  }

  private static ResponseEntity<Map<String, Object>> validationFailed(
      Map<String, List<String>> details) {
    return ResponseEntity.badRequest().body(body("Validation failed", "VALIDATION_ERROR", details));
  }

  private static void addDetail(Map<String, List<String>> details, String field, String message) {
    details.computeIfAbsent(topLevelField(field), k -> new ArrayList<>()).add(message);
  }

  /**
   * {@code initialKeys[2]} becomes {@code initial_keys}, {@code originalPrice} becomes
   * {@code original_price}; matches the keys of zod's {@code flatten().fieldErrors}.
   */
  public static String topLevelField(String field) {
    if (field == null || field.isEmpty()) {
      return "_form";
    }
    int cut = field.length();
    int bracket = field.indexOf('[');
    int dot = field.indexOf('.');
    if (bracket >= 0) cut = Math.min(cut, bracket);
    if (dot >= 0) cut = Math.min(cut, dot);
    return camelToSnake(field.substring(0, cut));
  }

  static String camelToSnake(String name) {
    StringBuilder out = new StringBuilder(name.length() + 4);
    for (char c : name.toCharArray()) {
      if (Character.isUpperCase(c)) {
        out.append('_').append(Character.toLowerCase(c));
      } else {
        out.append(c);
      }
    }
    return out.toString();
  }

  private static Map<String, Object> body(String message, String code, Map<String, ?> details) {
    Map<String, Object> map = new LinkedHashMap<>();
    map.put("error", message);
    if (details != null) {
      map.put("details", details);
    }
    map.put("code", code);
    return map;
  }
}
