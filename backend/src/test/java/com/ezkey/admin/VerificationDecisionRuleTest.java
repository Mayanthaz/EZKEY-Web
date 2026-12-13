package com.ezkey.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ezkey.seller.auth.SellerAuthService;
import org.junit.jupiter.api.Test;

/**
 * The Didit approval rule for admin KYC decisions now lives in the database
 * ({@code admin_internal_didit_ok}, migration 009). What stays in Java is the seller API's account
 * check that an admin suspension or ban feeds into.
 */
class VerificationDecisionRuleTest {

  @Test
  void suspendedOrBannedAccountsNeverGetSellerAccess() {
    assertThat(SellerAuthService.isBlocked("suspended")).isTrue();
    assertThat(SellerAuthService.isBlocked("banned")).isTrue();
    assertThat(SellerAuthService.isBlocked("active")).isFalse();
    assertThat(SellerAuthService.isBlocked(null)).isFalse();
  }
}
