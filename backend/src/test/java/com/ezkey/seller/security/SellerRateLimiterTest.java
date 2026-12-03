package com.ezkey.seller.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;

class SellerRateLimiterTest {

  private final AtomicLong now = new AtomicLong(1_000_000);
  private final SellerRateLimiter limiter = new SellerRateLimiter(now::get);

  @Test
  void allowsUpToTheLimitThenBlocksUntilTheWindowResets() {
    for (int i = 0; i < 5; i++) {
      assertThat(limiter.tryAcquire(SellerRateLimiter.Limit.PAYOUT, "seller-1")).isZero();
    }
    long retryAfter = limiter.tryAcquire(SellerRateLimiter.Limit.PAYOUT, "seller-1");
    assertThat(retryAfter).isEqualTo(3600);

    now.addAndGet(3_600_000);
    assertThat(limiter.tryAcquire(SellerRateLimiter.Limit.PAYOUT, "seller-1")).isZero();
  }

  @Test
  void countsEachSellerAndEachLimitSeparately() {
    for (int i = 0; i < 5; i++) {
      limiter.tryAcquire(SellerRateLimiter.Limit.PAYOUT, "seller-1");
    }
    assertThat(limiter.tryAcquire(SellerRateLimiter.Limit.PAYOUT, "seller-2")).isZero();
    assertThat(limiter.tryAcquire(SellerRateLimiter.Limit.UPLOAD, "seller-1")).isZero();
  }

  @Test
  void checkThrows429() {
    for (int i = 0; i < 5; i++) {
      limiter.check(SellerRateLimiter.Limit.PAYOUT, "s");
    }
    assertThatThrownBy(() -> limiter.check(SellerRateLimiter.Limit.PAYOUT, "s"))
        .isInstanceOfSatisfying(RateLimitedException.class, e -> {
          assertThat(e.getStatus()).isEqualTo(429);
          assertThat(e.getCode()).isEqualTo("RATE_LIMITED");
        });
  }
}
