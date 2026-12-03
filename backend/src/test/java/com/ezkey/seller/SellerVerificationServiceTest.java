package com.ezkey.seller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.didit.DiditService;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.supabase.SupabaseClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class SellerVerificationServiceTest {

  private static final String USER = "11111111-1111-1111-1111-111111111111";
  private static final String OTHER_USER = "22222222-2222-2222-2222-222222222222";
  private static final String ROW_ID = "33333333-3333-3333-3333-333333333333";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private final SupabaseClient supabase = mock(SupabaseClient.class);
  private final SellerDataClient data = mock(SellerDataClient.class);
  private final SellerVerificationService service =
      new SellerVerificationService(supabase, data, MAPPER);

  private static SellerVerificationService.UpdateInput didit(String status) {
    return new SellerVerificationService.UpdateInput(
        USER, "didit-session-1", status, null, "wf", null, USER, null, null, null, null, null,
        null, "evt-1", null, null, null, null);
  }

  private void stored(String owner, String applicationStatus) throws Exception {
    JsonNode row = MAPPER.readTree(
        "{\"id\":\"" + ROW_ID + "\",\"user_id\":\"" + owner + "\",\"application_status\":\""
            + applicationStatus + "\"}");
    when(data.firstRow(eq("seller_verifications"), anyString())).thenReturn(row);
  }

  private void adminDecisionLogged(boolean logged) throws Exception {
    when(data.firstRow(eq("admin_audit_log"), anyString()))
        .thenReturn(logged ? MAPPER.readTree("{\"id\":\"x\"}") : null);
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> savedVerification() {
    ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
    verify(supabase).upsert(eq("seller_verifications"), captor.capture(), eq("didit_session_id"));
    return captor.getValue();
  }

  @Test
  void diditApprovalOnlyMeansWaitingForAdmin() {
    assertThat(DiditService.mapDiditStatusToVerificationStatus("Approved")).isEqualTo("submitted");
    assertThat(DiditService.mapDiditStatusToVerificationStatus("Declined")).isEqualTo("rejected");

    SellerVerificationService.UpdateResult result = service.applyUpdate(didit("Approved"));

    assertThat(result.applicationStatus()).isEqualTo("submitted");
    assertThat(result.approved()).isFalse();
    assertThat(savedVerification())
        .containsEntry("application_status", "submitted")
        .containsEntry("status", "Approved")
        .doesNotContainKey("approved_at");
    // Seller access is never granted by a Didit update.
    verify(supabase, never()).updateProfileRole(anyString(), anyMap());
  }

  @Test
  void adminApprovalIsNeverOverwrittenByDidit() throws Exception {
    stored(USER, "verified");

    SellerVerificationService.UpdateResult result = service.applyUpdate(didit("Declined"));

    assertThat(result.applicationStatus()).isEqualTo("verified");
    assertThat(savedVerification())
        .containsEntry("status", "Declined") // raw Didit status is still recorded
        .doesNotContainKeys("application_status", "rejected_at");
  }

  @Test
  void adminRejectionIsNeverOverwrittenByDidit() throws Exception {
    stored(USER, "rejected");
    adminDecisionLogged(true);

    SellerVerificationService.UpdateResult result = service.applyUpdate(didit("Approved"));

    assertThat(result.applicationStatus()).isEqualTo("rejected");
    assertThat(savedVerification()).doesNotContainKey("application_status");
  }

  @Test
  void diditMayReviseItsOwnRejection() throws Exception {
    stored(USER, "rejected");
    adminDecisionLogged(false);

    SellerVerificationService.UpdateResult result = service.applyUpdate(didit("Approved"));

    assertThat(result.applicationStatus()).isEqualTo("submitted");
  }

  @Test
  void aSessionCannotBeMovedToAnotherUser() throws Exception {
    stored(OTHER_USER, "submitted");

    assertThatThrownBy(() -> service.applyUpdate(didit("Approved")))
        .isInstanceOf(IllegalStateException.class);
    verify(supabase, never()).upsert(anyString(), any(), anyString());
  }

  @Test
  void vendorDetailsKeepAdminDecision() throws Exception {
    stored(USER, "verified");

    service.applyUpdate(didit("Approved"));

    // Nothing to write for vendor_details: no business fields and the status is locked.
    verify(supabase, never()).upsert(eq("vendor_details"), any(), anyString());
    verify(data).firstRow(eq("seller_verifications"), startsWith("select=id,user_id"));
  }
}
