package com.ezkey.payment;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.supabase.SupabaseClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@SpringBootTest(properties = {
  "ezkey.payhere.merchant-id=1239954",
  "ezkey.payhere.merchant-secret=mvc-test-secret",
  // Retrieval API off: otherwise PAYHERE_APP_ID from .env.local makes the test call PayHere.
  "ezkey.payhere.app-id=",
  "ezkey.payhere.app-secret=",
  "ezkey.supabase.url=http://localhost:1",
  "ezkey.supabase.service-role-key=test-service-key"
})
@AutoConfigureMockMvc
class PaymentApiMvcTest {

  private static final String ORDER = "11111111-1111-1111-1111-111111111111";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  @Autowired private MockMvc mvc;
  @MockBean private SupabaseClient supabase;
  @MockBean private SellerDataClient data;
  @MockBean private PaymentSettlementService settlement;

  private static final String VALID_BODY = "{\"listing_id\":\"" + ORDER + "\",\"quantity\":1,"
      + "\"first_name\":\"Nimal\",\"last_name\":\"Perera\",\"phone\":\"0771234567\","
      + "\"address\":\"12 Main St\",\"city\":\"Colombo\",\"country\":\"Sri Lanka\"}";

  @Test
  void forgedNotificationsCannotBlockSignedOnes() throws Exception {
    for (int i = 0; i < 20; i++) {
      mvc.perform(notification("0".repeat(32))).andExpect(status().isBadRequest());
    }
    mvc.perform(notification("0".repeat(32))).andExpect(status().isTooManyRequests());
    mvc.perform(notification(PayHereSigner.notificationSignature(
            "1239954", ORDER, "10.00", "USD", "2", "mvc-test-secret")))
        .andExpect(status().isOk());
  }

  /** From its own address, so the exhausted limit does not leak into other tests. */
  private static MockHttpServletRequestBuilder notification(String signature) {
    return post("/api/webhooks/payhere")
        .with(r -> {
          r.setRemoteAddr("203.0.113.7");
          return r;
        })
        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
        .param("merchant_id", "1239954").param("order_id", ORDER)
        .param("payhere_amount", "10.00").param("payhere_currency", "USD")
        .param("status_code", "2").param("md5sig", signature);
  }

  @Test
  void checkoutNeedsASignedInUser() throws Exception {
    mvc.perform(post("/api/checkout/payhere")
            .contentType(MediaType.APPLICATION_JSON).content(VALID_BODY))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
  }

  @Test
  void checkoutRejectsCrossSitePosts() throws Exception {
    mvc.perform(post("/api/checkout/payhere")
            .header("Sec-Fetch-Site", "cross-site")
            .header("Origin", "https://evil.example")
            .contentType(MediaType.APPLICATION_JSON).content(VALID_BODY))
        .andExpect(status().isForbidden());
  }

  @Test
  void checkoutValidatesBillingFields() throws Exception {
    String bad = VALID_BODY.replace("Nimal", "<script>");
    mvc.perform(post("/api/checkout/payhere")
            .contentType(MediaType.APPLICATION_JSON).content(bad))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
        .andExpect(jsonPath("$.details.first_name").exists());
  }

  @Test
  void orderStatusNeedsASignedInUser() throws Exception {
    mvc.perform(get("/api/checkout/orders/" + ORDER)).andExpect(status().isUnauthorized());
  }

  private MockHttpServletRequestBuilder notify(String ip, String sig, String amount) {
    return post("/api/webhooks/payhere")
        .with(r -> {
          r.setRemoteAddr(ip);
          return r;
        })
        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
        .param("merchant_id", "1239954")
        .param("order_id", ORDER)
        .param("payment_id", "320025071278")
        .param("payhere_amount", amount)
        .param("payhere_currency", "LKR")
        .param("status_code", "2")
        .param("md5sig", sig);
  }

  @Test
  void forgedNotificationsAreRejectedThenThrottled() throws Exception {
    for (int i = 0; i < 20; i++) {
      mvc.perform(notify("10.9.9.9", "BAD", "100.00")).andExpect(status().isBadRequest());
    }
    mvc.perform(notify("10.9.9.9", "BAD", "100.00")).andExpect(status().isTooManyRequests());
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void validNotificationIsAccepted() throws Exception {
    when(settlement.order(ORDER)).thenReturn(MAPPER.readTree(
        "{\"id\":\"" + ORDER + "\",\"status\":\"pending\"}"));
    when(settlement.payherePayment(ORDER)).thenReturn(MAPPER.readTree(
        "{\"id\":\"22222222-2222-2222-2222-222222222222\",\"amount\":100.00,"
            + "\"currency\":\"LKR\",\"status\":\"pending\"}"));
    when(settlement.markPaid(any(), any(), anyString(), any(), any()))
        .thenReturn(PaymentSettlementService.PaidOutcome.CONFIRMED);
    String sig = PayHereSigner.notificationSignature(
        "1239954", ORDER, "100.00", "LKR", "2", "mvc-test-secret");
    mvc.perform(notify("10.1.1.1", sig, "100.00")).andExpect(status().isOk());
    verify(settlement).markPaid(any(), any(), any(), any(), any());
  }

  // ------------------------------------------------------------------ add funds

  private static final String TOP_UP_BODY = "{\"amount\":50,"
      + "\"first_name\":\"Nimal\",\"last_name\":\"Perera\",\"phone\":\"0771234567\","
      + "\"address\":\"12 Main St\",\"city\":\"Colombo\",\"country\":\"Sri Lanka\"}";

  @Test
  void topUpNeedsASignedInUser() throws Exception {
    mvc.perform(post("/api/checkout/topup")
            .contentType(MediaType.APPLICATION_JSON).content(TOP_UP_BODY))
        .andExpect(status().isUnauthorized());
    verify(data, never()).insert(anyString(), any());
  }

  @Test
  void topUpRejectsCrossSitePosts() throws Exception {
    mvc.perform(post("/api/checkout/topup")
            .header("Sec-Fetch-Site", "cross-site")
            .header("Origin", "https://evil.example")
            .contentType(MediaType.APPLICATION_JSON).content(TOP_UP_BODY))
        .andExpect(status().isForbidden());
  }

  @Test
  void topUpAmountIsLimited() throws Exception {
    for (String amount : new String[] {"0.5", "500.01", "-10", "12.345"}) {
      mvc.perform(post("/api/checkout/topup")
              .contentType(MediaType.APPLICATION_JSON)
              .content(TOP_UP_BODY.replace("\"amount\":50", "\"amount\":" + amount)))
          .andExpect(status().isBadRequest())
          .andExpect(jsonPath("$.details.amount").exists());
    }
  }

  @Test
  void topUpStatusNeedsASignedInUser() throws Exception {
    mvc.perform(get("/api/checkout/topups/" + ORDER)).andExpect(status().isUnauthorized());
  }
}
