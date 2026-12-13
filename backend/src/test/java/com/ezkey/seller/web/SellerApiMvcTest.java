package com.ezkey.seller.web;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ezkey.seller.auth.SellerAuthService;
import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

/** The seller API through the real HTTP stack, with the login check and database faked. */
@SpringBootTest(properties =
    "ezkey.seller.key-encryption-secret=0123456789abcdef0123456789abcdef-test-only")
@AutoConfigureMockMvc
class SellerApiMvcTest {

  @Autowired private MockMvc mvc;
  @MockBean private SellerAuthService auth;
  @MockBean private SellerDataClient data;

  private String sellerId;

  private static JsonNode json(String value) throws Exception {
    return new ObjectMapper().readTree(value);
  }

  @BeforeEach
  void signIn() {
    // A fresh seller per test, so rate-limit counters do not carry over between tests.
    sellerId = UUID.randomUUID().toString();
    when(auth.authenticate(any(), any())).thenReturn(new SellerAuthService.Result(
        SellerAuthService.Outcome.OK,
        new SellerUser(sellerId, "s@x.io", "seller", "keymaster", "token")));
  }

  @Test
  void listsListingsInTheOldShape() throws Exception {
    when(data.rows(eq("listings"), anyString())).thenReturn(json(
        "[{\"id\":\"l1\",\"seller_id\":\"" + sellerId + "\",\"title\":\"Elden Ring\",\"price\":59.99,"
            + "\"status\":\"active\",\"view_count\":3,\"images\":[],\"stock_count\":1,\"sold_count\":0,"
            + "\"category\":{\"slug\":\"game-keys\",\"name\":\"Game Keys\"}}]"));

    mvc.perform(get("/api/seller/listings"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.success").value(true))
        .andExpect(jsonPath("$.listings[0].title").value("Elden Ring"))
        .andExpect(jsonPath("$.listings[0].price").value(59.99))
        .andExpect(jsonPath("$.listings[0].views").value(3))
        .andExpect(jsonPath("$.listings[0].category_name").value("Game Keys"));
  }

  @Test
  void validationErrorsUseTheZodShape() throws Exception {
    mvc.perform(put("/api/seller/listings/" + UUID.randomUUID())
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"platform\":\"commodore\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
        .andExpect(jsonPath("$.details.platform[0]").value("Invalid option"));
  }

  @Test
  void missingListingIs404WithTheOldMessage() throws Exception {
    mvc.perform(get("/api/seller/listings/" + UUID.randomUUID()))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.error").value("Listing not found or access denied"));
  }

  @Test
  void payoutAboveBalanceIsRefused() throws Exception {
    when(data.firstRow(eq("profiles"), anyString())).thenReturn(json("{\"balance\":12}"));
    when(data.firstRow(eq("vendor_details"), anyString()))
        .thenReturn(json("{\"bank_info\":\"Sampath Bank 1234567890\"}"));
    when(data.rows(eq("orders"), anyString())).thenReturn(json(
        "[{\"status\":\"completed\",\"total_price\":5000,\"platform_fee\":0}]"));
    when(data.rows(eq("withdrawals"), anyString())).thenReturn(json("[]"));

    mvc.perform(post("/api/seller/payouts")
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"amount\":2450.25,\"method\":\"bank_transfer\",\"destination\":\"me@x.io\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error")
            .value("Insufficient available balance. Requested: $2450.25, Available: $12.00"));
  }

  @Test
  void payoutsAreRateLimited() throws Exception {
    when(data.firstRow(eq("profiles"), anyString())).thenReturn(json("{\"balance\":0}"));
    String body = "{\"amount\":10,\"method\":\"bank_transfer\",\"destination\":\"me@x.io\"}";
    for (int i = 0; i < 5; i++) {
      mvc.perform(post("/api/seller/payouts").contentType(MediaType.APPLICATION_JSON).content(body))
          .andExpect(status().isBadRequest());
    }
    mvc.perform(post("/api/seller/payouts").contentType(MediaType.APPLICATION_JSON).content(body))
        .andExpect(status().isTooManyRequests());
  }

  @Test
  void databaseFailureGivesTheRouteMessageNotDetails() throws Exception {
    when(data.rows(eq("orders"), anyString()))
        .thenThrow(new com.ezkey.seller.error.SellerException(502, "DATABASE_ERROR", "db exploded"));

    mvc.perform(get("/api/seller/orders"))
        .andExpect(status().isInternalServerError())
        .andExpect(jsonPath("$.error").value("Failed to fetch orders"))
        .andExpect(jsonPath("$.code").value("SERVER_ERROR"));
  }
}
