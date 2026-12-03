package com.ezkey.seller.service;

import static com.ezkey.seller.service.SellerListingServiceTest.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.dto.SellerSettingsRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class SellerOrderAndSettingsServiceTest {

  private static final String SELLER = SellerListingServiceTest.SELLER;
  private static final String ORDER = "44444444-4444-4444-4444-444444444444";
  private static final SellerUser USER =
      new SellerUser(SELLER, "s@x.io", "seller", "keymaster", "seller-access-token");

  private final SellerDataClient data = mock(SellerDataClient.class);
  private final KeyEncryptionService crypto =
      new KeyEncryptionService("0123456789abcdef0123456789abcdef-test-only");
  private final SellerOrderService orders = new SellerOrderService(data);
  private final SellerSettingsService settings = new SellerSettingsService(data, crypto);

  private static JsonNode order(String status) throws Exception {
    return json("{\"id\":\"" + ORDER + "\",\"order_number\":\"ORD-1\",\"seller_id\":\"" + SELLER + "\","
        + "\"buyer_id\":\"b\",\"listing_id\":\"l\",\"quantity\":1,\"unit_price\":10,"
        + "\"total_price\":10,\"platform_fee\":0.5,\"status\":\"" + status + "\",\"delivery_data\":null,"
        + "\"created_at\":\"t\",\"listing\":{\"title\":\"Elden Ring\"},"
        + "\"buyer\":{\"username\":\"buyer1\",\"display_name\":null},\"escrow\":{\"status\":\"held\"}}");
  }

  @Test
  void orderKeepsTheOldFieldNames() throws Exception {
    Map<String, Object> o = SellerOrderService.toOrder(order("paid"));
    assertThat(o)
        .containsEntry("buyer_name", "buyer1")
        .containsEntry("product_title", "Elden Ring")
        .containsEntry("escrow_status", "held");
    assertThat(o.get("net_earnings").toString()).isEqualTo("9.5");
  }

  @Test
  @SuppressWarnings("unchecked")
  void deliveryRunsAsTheSellerThroughTheDatabaseFunction() throws Exception {
    when(data.firstRow(eq("orders"), anyString())).thenReturn(order("paid"), order("delivered"));
    when(data.insert(eq("notifications"), any())).thenReturn(json("[]"));

    Map<String, Object> result = orders.deliver(USER, ORDER, List.of("KEY-1"), null);

    ArgumentCaptor<Map<String, Object>> args = ArgumentCaptor.forClass(Map.class);
    verify(data).rpcAsUser(eq("deliver_order"), args.capture(), eq("seller-access-token"));
    assertThat(args.getValue()).containsEntry("p_order_id", ORDER);
    assertThat((Map<String, Object>) args.getValue().get("p_delivery_data"))
        .containsEntry("keys", List.of("KEY-1"))
        .containsEntry("note", "Dispatched by seller");
    assertThat(result).containsEntry("status", "delivered");
  }

  @Test
  void cannotDeliverSomeoneElsesOrUnpaidOrders() throws Exception {
    assertThatThrownBy(() -> orders.deliver(USER, ORDER, List.of("K"), null))
        .isInstanceOfSatisfying(SellerException.class, e -> assertThat(e.getStatus()).isEqualTo(404));

    when(data.firstRow(eq("orders"), anyString())).thenReturn(order("pending"));
    assertThatThrownBy(() -> orders.deliver(USER, ORDER, List.of("K"), null))
        .isInstanceOfSatisfying(SellerException.class, e -> assertThat(e.getStatus()).isEqualTo(409));
    verify(data, never()).rpcAsUser(anyString(), any(), anyString());
  }

  @Test
  void unknownStatusFilterMatchesNothing() {
    assertThat(orders.list(SELLER, "x&select=*")).isEmpty();
    verify(data, never()).rows(anyString(), anyString());
  }

  @Test
  @SuppressWarnings("unchecked")
  void bankDetailsAreEncryptedAndTheMaskIsNotSavedBack() throws Exception {
    when(data.firstRow(eq("vendor_details"), anyString())).thenReturn(json("{\"id\":\"v\"}"));

    settings.update(USER, new SellerSettingsRequest("Store", "s@x.io", "", "bank_transfer", "",
        "Chase Bank 1234 4821"));
    settings.update(USER, new SellerSettingsRequest("Store", "s@x.io", "", "bank_transfer", "",
        "•••• 4821"));

    ArgumentCaptor<Map<String, Object>> patches = ArgumentCaptor.forClass(Map.class);
    verify(data, org.mockito.Mockito.times(2))
        .patch(eq("vendor_details"), eq("user_id=eq." + SELLER), patches.capture());
    Map<String, Object> first = patches.getAllValues().get(0);
    Map<String, Object> second = patches.getAllValues().get(1);

    String stored = ((Map<String, String>) first.get("bank_info")).get("account");
    assertThat(stored).startsWith("v1:");
    assertThat(crypto.decrypt(stored, "vendor_bank_info:" + SELLER)).isEqualTo("Chase Bank 1234 4821");
    assertThat(second).doesNotContainKey("bank_info"); // masked value: keep what is stored
  }

  @Test
  void settingsReturnBankDetailsMasked() throws Exception {
    String stored = crypto.encrypt("Chase Bank 1234 4821", "vendor_bank_info:" + SELLER);
    when(data.firstRow(eq("vendor_details"), anyString())).thenReturn(json(
        "{\"business_name\":\"Store\",\"bank_info\":{\"account\":\"" + stored + "\"}}"));

    Map<String, Object> result = settings.get(USER);

    assertThat(result).containsEntry("bank_account_info", "•••• 4821");
  }
}
