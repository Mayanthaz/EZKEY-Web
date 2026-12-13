package com.ezkey.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ezkey.seller.auth.SellerAuthService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class VerificationDecisionRuleTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();

  private static JsonNode row(String status, String workflowId, String sessionId) throws Exception {
    return MAPPER.readTree("{\"status\":\"" + status + "\",\"workflow_id\":\"" + workflowId
        + "\",\"didit_session_id\":\"" + sessionId + "\"}");
  }

  @Test
  void adminCanApproveOnlyAfterARealDiditApproval() throws Exception {
    assertThat(AdminApiController.passedDiditCheck(row("Approved", "wf-123", "a1b2"))).isTrue();

    assertThat(AdminApiController.passedDiditCheck(row("In Review", "wf-123", "a1b2"))).isFalse();
    assertThat(AdminApiController.passedDiditCheck(row("Declined", "wf-123", "a1b2"))).isFalse();
    // Records written by the old self-approval route said "Approved" without any Didit check.
    assertThat(AdminApiController.passedDiditCheck(
        row("Approved", "inbuilt_biometric_kyc", "a1b2"))).isFalse();
    assertThat(AdminApiController.passedDiditCheck(
        row("Approved", "wf-123", "inbuilt_1a2b3c4d_1700000000"))).isFalse();
  }

  @Test
  void onlyRealDiditSessionsCanBeRefreshedOrSettledInDidit() throws Exception {
    assertThat(AdminApiController.hasRealDiditSession(
        row("In Review", "wf-123", "ad04c7e0-ec93-4669-ba25-8283105e7931"))).isTrue();
    assertThat(AdminApiController.hasRealDiditSession(
        row("Approved", "wf-123", "test-session-5ab9ee91-5a6f-4684-be63-c0435c52380b"))).isFalse();
    assertThat(AdminApiController.hasRealDiditSession(
        row("Approved", "wf-123", "inbuilt_1a2b3c4d_1700000000"))).isFalse();
    assertThat(AdminApiController.hasRealDiditSession(
        row("Approved", "inbuilt_biometric_kyc", "ad04c7e0-ec93-4669-ba25-8283105e7931"))).isFalse();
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
