package com.ezkey.seller.security;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import org.springframework.stereotype.Component;

/**
 * In-memory fixed-window rate limits per seller. Limits are per backend instance; that is enough
 * for a single backend. If the backend is ever scaled to several instances, move this to a shared
 * store.
 */
@Component
public class SellerRateLimiter {

  /** Each limit: how many requests per window. */
  public enum Limit {
    /** Every seller API request. */
    GENERAL(120, Duration.ofMinutes(1)),
    /** Image uploads. */
    UPLOAD(20, Duration.ofMinutes(1)),
    /** Adding keys to a listing's vault. */
    ADD_KEYS(30, Duration.ofMinutes(1)),
    /** Payout requests. */
    PAYOUT(5, Duration.ofHours(1)),
    /** Starting or checking KYC. */
    KYC(10, Duration.ofHours(1)),
    /** Polling one's own KYC status (each check calls Didit). */
    KYC_STATUS(30, Duration.ofMinutes(1)),
    /** Starting a PayHere checkout (creates an order and reserves stock). */
    CHECKOUT(10, Duration.ofMinutes(10)),
    /** Reading or cancelling one's own checkout order. */
    CHECKOUT_STATUS(60, Duration.ofMinutes(1)),
    /** Reading one's own orders and delivered keys. */
    BUYER_ORDERS(60, Duration.ofMinutes(1)),
    /** PayHere notifications with a bad signature, per remote address. */
    PAYHERE_BAD_SIGNATURE(20, Duration.ofMinutes(10));

    final int max;
    final long windowMillis;

    Limit(int max, Duration window) {
      this.max = max;
      this.windowMillis = window.toMillis();
    }
  }

  private static final int CLEANUP_THRESHOLD = 10_000;

  private static final class Window {
    long start;
    int count;
  }

  private final Map<String, Window> windows = new ConcurrentHashMap<>();
  private final LongSupplier clock;

  public SellerRateLimiter() {
    this(System::currentTimeMillis);
  }

  SellerRateLimiter(LongSupplier clock) {
    this.clock = clock;
  }

  /** Counts one request; throws {@link RateLimitedException} (429) when over the limit. */
  public void check(Limit limit, String subject) {
    long retryAfter = tryAcquire(limit, subject);
    if (retryAfter > 0) {
      throw new RateLimitedException(retryAfter);
    }
  }

  /** True when {@code subject} has used up {@code limit} in the current window. Counts nothing. */
  public boolean isExhausted(Limit limit, String subject) {
    Window w = windows.get(limit.name() + ":" + subject);
    if (w == null) {
      return false;
    }
    synchronized (w) {
      return clock.getAsLong() - w.start < limit.windowMillis && w.count >= limit.max;
    }
  }

  /** Counts one request. Returns 0 when allowed, else the seconds until the window resets. */
  public long tryAcquire(Limit limit, String subject) {
    long now = clock.getAsLong();
    if (windows.size() > CLEANUP_THRESHOLD) {
      windows.entrySet().removeIf(e -> now - e.getValue().start >= Duration.ofHours(1).toMillis());
    }
    long[] retryAfter = {0};
    windows.compute(limit.name() + ":" + subject, (key, w) -> {
      if (w == null || now - w.start >= limit.windowMillis) {
        w = new Window();
        w.start = now;
      }
      if (w.count >= limit.max) {
        retryAfter[0] = Math.max(1, (w.start + limit.windowMillis - now + 999) / 1000);
      } else {
        w.count++;
      }
      return w;
    });
    return retryAfter[0];
  }
}
