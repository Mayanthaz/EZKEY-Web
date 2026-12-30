package com.ezkey.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ezkey.seller.SellerVerificationService;
import com.ezkey.supabase.SupabaseClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
  "ezkey.didit.webhook-secret=" + DiditWebhookSecurityTest.SECRET,
  "ezkey.supabase.url=http://localhost:1",
  "ezkey.supabase.service-role-key=test-service-key"
})
@AutoConfigureMockMvc
class DiditWebhookSecurityTest {

  static final String SECRET = "test-webhook-secret";
  private static final String OWNER = "11111111-1111-1111-1111-111111111111";
  private static final String ATTACKER = "99999999-9999-9999-9999-999999999999";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  @Autowired private MockMvc mvc;
  @MockBean private SupabaseClient supabase;
  @MockBean private SellerVerificationService verifications;

  private long now;

  @BeforeEach
  void setUp() throws Exception {
    now = System.currentTimeMillis() / 1000;
    when(supabase.insertWebhookEvent(anyMap()))
        .thenReturn(new SupabaseClient.RestInsertResult(201, "[]"));
    when(supabase.updateWebhookEvent(anyString(), anyMap()))
        .thenReturn(new SupabaseClient.RestInsertResult(200, "[]"));
    when(supabase.selectSellerVerificationBySessionId("sess-1"))
        .thenReturn(MAPPER.readTree("{\"user_id\":\"" + OWNER + "\"}"));
    when(verifications.applyUpdate(any()))
        .thenReturn(new SellerVerificationService.UpdateResult("submitted", false));
  }

  private String body() {
    return "{\"session_id\":\"sess-1\",\"status\":\"Approved\",\"webhook_type\":\"status.updated\","
        + "\"timestamp\":" + now + ",\"vendor_data\":\"" + ATTACKER + "\",\"event_id\":\"evt-forged\"}";
  }

  private static String hmac(String value) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
  }

  private SellerVerificationService.UpdateInput appliedUpdate() {
    ArgumentCaptor<SellerVerificationService.UpdateInput> captor =
        ArgumentCaptor.forClass(SellerVerificationService.UpdateInput.class);
    verify(verifications).applyUpdate(captor.capture());
    return captor.getValue();
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> storedEvent() {
    ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
    verify(supabase).insertWebhookEvent(captor.capture());
    return captor.getValue();
  }

  @Test
  void oversizedBodyIsRefusedBeforeAnyWork() throws Exception {
    mvc.perform(post("/api/webhooks/didit")
            .contentType(MediaType.APPLICATION_JSON)
            .content(new byte[DiditWebhookController.MAX_BODY_BYTES + 1]))
        .andExpect(status().isPayloadTooLarge());
    verify(supabase, org.mockito.Mockito.never()).insertWebhookEvent(anyMap());
  }

  @Test
  void simpleSignatureCannotRedirectTheUpdateToAnotherUser() throws Exception {
    String signature = hmac(now + ":sess-1:Approved:status.updated");

    mvc.perform(post("/api/webhooks/didit")
            .contentType(MediaType.APPLICATION_JSON)
            .header("X-Timestamp", String.valueOf(now)) // capitalised on purpose
            .header("x-signature-simple", signature)
            .content(body()))
        .andExpect(status().isAccepted());

    // vendor_data is not covered by the simple signature, so the owner comes from the database.
    assertThat(appliedUpdate().userId()).isEqualTo(OWNER);
    // event_id is not signed either: the idempotency key uses signed fields only.
    assertThat((String) storedEvent().get("idempotency_key"))
        .isEqualTo("simple:" + now + ":sess-1:Approved:status.updated");
  }

  @Test
  void fullySignedBodyIsTrusted() throws Exception {
    String body = body();
    mvc.perform(post("/api/webhooks/didit")
            .contentType(MediaType.APPLICATION_JSON)
            .header("x-timestamp", String.valueOf(now))
            .header("x-signature", hmac(body))
            .content(body))
        .andExpect(status().isAccepted());

    assertThat(appliedUpdate().userId()).isEqualTo(ATTACKER);
    assertThat(storedEvent().get("idempotency_key")).isEqualTo("evt-forged");
  }

  @Test
  void badSignatureIsRejected() throws Exception {
    mvc.perform(post("/api/webhooks/didit")
            .contentType(MediaType.APPLICATION_JSON)
            .header("x-timestamp", String.valueOf(now))
            .header("x-signature", "00")
            .content(body()))
        .andExpect(status().isUnauthorized());
    verify(supabase, never()).insertWebhookEvent(anyMap());
  }

  @Test
  void onlyAUniqueViolationCountsAsDuplicate() throws Exception {
    String body = body();
    when(supabase.insertWebhookEvent(anyMap()))
        .thenReturn(new SupabaseClient.RestInsertResult(409, "{\"code\":\"23505\"}"));
    mvc.perform(post("/api/webhooks/didit")
            .contentType(MediaType.APPLICATION_JSON)
            .header("x-timestamp", String.valueOf(now))
            .header("x-signature", hmac(body))
            .content(body))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.duplicate").value(true));

    // A foreign-key violation is a real failure: Didit must retry it.
    when(supabase.insertWebhookEvent(anyMap()))
        .thenReturn(new SupabaseClient.RestInsertResult(409, "{\"code\":\"23503\"}"));
    mvc.perform(post("/api/webhooks/didit")
            .contentType(MediaType.APPLICATION_JSON)
            .header("x-timestamp", String.valueOf(now))
            .header("x-signature", hmac(body))
            .content(body))
        .andExpect(status().isInternalServerError());
  }

  @Test
  void filterValuesAreEncoded() {
    assertThat(SupabaseClient.enc("abc:In Review:status.updated"))
        .isEqualTo("abc%3AIn%20Review%3Astatus.updated");
    assertThat(SupabaseClient.enc("x&select=*")).isEqualTo("x%26select%3D*");
    assertThat(DiditWebhookController.timestampSeconds("1700000000.5")).isEqualTo(1700000000L);
  }
}
