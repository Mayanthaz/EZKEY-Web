package com.ezkey.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.payment.BuyerAuthService;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.SellerRateLimiter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class BuyerOrderServiceTest {

  private static final String ORDER = "11111111-1111-1111-1111-111111111111";
  private static final String BUYER = "55555555-5555-5555-5555-555555555555";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private SellerDataClient data;
  private BuyerOrderService service;
  private final BuyerAuthService.Buyer buyer =
      new BuyerAuthService.Buyer(BUYER, "b@example.com", "buyer-token", null);

  @BeforeEach
  void setUp() {
    data = mock(SellerDataClient.class);
    service = new BuyerOrderService(data, new SellerRateLimiter(),
        mock(InstantDeliveryService.class));
  }

  private static JsonNode order(String status) throws Exception {
    return MAPPER.readTree("{\"id\":\"" + ORDER + "\",\"status\":\"" + status
        + "\",\"total_price\":10,\"quantity\":1}");
  }

  @Test
  void confirmsADeliveredOrderAsTheBuyer() throws Exception {
    when(data.firstRow(eq("orders"), contains("buyer_id=eq." + BUYER)))
        .thenReturn(order("delivered"), order("completed"));

    Map<String, Object> result = service.confirmReceipt(buyer, ORDER);

    verify(data).rpcAsUser("confirm_delivery", Map.of("p_order_id", ORDER), "buyer-token");
    assertThat(result.get("status")).isEqualTo("completed");
  }

  @Test
  void anUndeliveredOrderCannotBeConfirmed() throws Exception {
    when(data.firstRow(eq("orders"), anyString())).thenReturn(order("paid"));
    assertThatThrownBy(() -> service.confirmReceipt(buyer, ORDER))
        .isInstanceOf(SellerException.class)
        .extracting(e -> ((SellerException) e).getStatus()).isEqualTo(409);
    verify(data, never()).rpcAsUser(anyString(), any(), anyString());
  }

  @Test
  void aDisputedOrderCannotBeConfirmed() throws Exception {
    when(data.firstRow(eq("orders"), anyString())).thenReturn(order("disputed"));
    assertThatThrownBy(() -> service.confirmReceipt(buyer, ORDER))
        .isInstanceOf(SellerException.class);
    verify(data, never()).rpcAsUser(anyString(), any(), anyString());
  }

  @Test
  void confirmingTwiceIsHarmless() throws Exception {
    when(data.firstRow(eq("orders"), anyString())).thenReturn(order("completed"));
    assertThat(service.confirmReceipt(buyer, ORDER).get("status")).isEqualTo("completed");
    verify(data, never()).rpcAsUser(anyString(), any(), anyString());
  }

  @Test
  void anotherBuyersOrderIsNotFound() {
    when(data.firstRow(eq("orders"), anyString())).thenReturn(null);
    assertThatThrownBy(() -> service.confirmReceipt(buyer, ORDER))
        .isInstanceOf(SellerException.class)
        .extracting(e -> ((SellerException) e).getStatus()).isEqualTo(404);
  }
}
