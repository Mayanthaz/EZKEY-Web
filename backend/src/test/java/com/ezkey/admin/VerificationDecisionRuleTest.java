package com.ezkey.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ezkey.seller.auth.SellerAuthService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/**
 * The Didit approval rule for admin KYC decisions now lives in the database
 * ({@code admin_internal_didit_ok}, migration 009). What stays in Java is the seller API's account
 * check that an admin suspension or ban feeds into.
 */
class VerificationDecisionRuleTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();

  @Test
  void onlyRealDiditSessionsCanBeRefreshedOrSettledInDidit() {
    String session = "ad04c7e0-ec93-4669-ba25-8283105e7931";
    assertThat(AdminApiController.hasRealDiditSession(session, "wf-123")).isTrue();
    assertThat(AdminApiController.hasRealDiditSession(
        "test-session-5ab9ee91-5a6f-4684-be63-c0435c52380b", "wf-123")).isFalse();
    assertThat(AdminApiController.hasRealDiditSession("inbuilt_1a2b3c4d_1700000000", "wf-123")).isFalse();
    assertThat(AdminApiController.hasRealDiditSession(session, "inbuilt_biometric_kyc")).isFalse();
    assertThat(AdminApiController.hasRealDiditSession(null, "wf-123")).isFalse();
  }

  @Test
  void diditWarningsAreCollectedOnceFromEveryCheck() throws Exception {
    JsonNode decision = MAPPER.readTree("""
        {"status":"In Review",
         "id_verifications":[{"status":"In Review","warnings":[
            {"risk":"COUNTRY_MISMATCH_WITH_PROVIDED"},{"risk":"DOB_MISMATCH_WITH_PROVIDED"}]}],
         "face_matches":[{"status":"Approved","warnings":[]}],
         "liveness":{"status":"In Review","warnings":[{"risk":"LOW_LIVENESS_SCORE"},
            {"risk":"DOB_MISMATCH_WITH_PROVIDED"}]}}
        """);
    assertThat(AdminApiController.diditWarnings(decision)).containsExactly(
        "COUNTRY_MISMATCH_WITH_PROVIDED", "DOB_MISMATCH_WITH_PROVIDED", "LOW_LIVENESS_SCORE");
    assertThat(AdminApiController.diditWarnings(null)).isEmpty();
  }

  @Test
  void suspendedOrBannedAccountsNeverGetSellerAccess() {
    assertThat(SellerAuthService.isBlocked("suspended")).isTrue();
    assertThat(SellerAuthService.isBlocked("banned")).isTrue();
    assertThat(SellerAuthService.isBlocked("active")).isFalse();
    assertThat(SellerAuthService.isBlocked(null)).isFalse();
  }
}
