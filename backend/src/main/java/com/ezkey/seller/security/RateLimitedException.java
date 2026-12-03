package com.ezkey.seller.security;

import com.ezkey.seller.error.SellerException;

/** 429 with a {@code Retry-After} header (added by {@code SellerExceptionHandler}). */
public class RateLimitedException extends SellerException {

  private final long retryAfterSeconds;

  public RateLimitedException(long retryAfterSeconds) {
    super(429, "RATE_LIMITED", "Too many requests. Please try again later.");
    this.retryAfterSeconds = retryAfterSeconds;
  }

  public long getRetryAfterSeconds() {
    return retryAfterSeconds;
  }
}
