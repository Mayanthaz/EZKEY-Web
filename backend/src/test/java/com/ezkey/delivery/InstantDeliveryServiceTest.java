package com.ezkey.delivery;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.ezkey.seller.service.SellerListingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class InstantDeliveryServiceTest {

  private static final String ORDER = "11111111-1111-1111-1111-111111111111";
  private static final String LISTING = "33333333-3333-3333-3333-333333333333";
  private static final String KEY_ID = "44444444-4444-4444-4444-444444444444";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private SellerDataClient data;
  private KeyEncryptionService crypto;
  private InstantDeliveryService service;

  @BeforeEach
  void setUp() {
    data = mock(SellerDataClient.class);
    crypto = new KeyEncryptionService("unit-test-secret-unit-test-secret-1234");
    service = new InstantDeliveryService(data, crypto);
  }

  private void claimReturns(String json) throws Exception {
    when(data.rpcAsService(eq("claim_order_keys"), any())).thenReturn(MAPPER.readTree(json));
  }

  private String readyClaim(String encrypted) {
    return "{\"state\":\"ready\",\"quantity\":1,\"keys\":[{\"id\":\"" + KEY_ID
        + "\",\"listing_id\":\"" + LISTING + "\",\"encrypted_key\":\"" + encrypted + "\"}]}";
  }

  @Test
  @SuppressWarnings("unchecked")
  void deliversTheVaultKeyWithoutStoringItInPlainText() throws Exception {
    String encrypted = crypto.encrypt("AAAA-BBBB-CCCC-DDDD",
        SellerListingService.keyContext(LISTING));
    claimReturns(readyClaim(encrypted));
    when(data.rpcAsService(eq("complete_instant_delivery"), any()))
        .thenReturn(MAPPER.readTree("true"));

    assertThat(service.deliver(ORDER)).isEqualTo(InstantDeliveryService.Outcome.DELIVERED);

    ArgumentCaptor<Object> args = ArgumentCaptor.forClass(Object.class);
    verify(data).rpcAsService(eq("complete_instant_delivery"), args.capture());
    Map<String, Object> sent = (Map<String, Object>) args.getValue();
    assertThat(sent.get("p_key_ids")).isEqualTo(List.of(KEY_ID));
    String deliveryData = MAPPER.writeValueAsString(sent.get("p_delivery_data"));
    assertThat(deliveryData).doesNotContain("AAAA-BBBB-CCCC-DDDD");
    assertThat(deliveryData).contains("AAAA-••••-••••-DDDD");
  }

  @Test
  void anEntryThatCannotBeDecryptedIsNotDelivered() throws Exception {
    String foreign = new KeyEncryptionService("another-secret-another-secret-123456")
        .encrypt("KEY", SellerListingService.keyContext(LISTING));
    claimReturns(readyClaim(foreign));

    assertThat(service.deliver(ORDER)).isEqualTo(InstantDeliveryService.Outcome.FAILED);
    verify(data, never()).rpcAsService(eq("complete_instant_delivery"), any());
  }

  @Test
  void waitsWhenTheVaultIsShort() throws Exception {
    claimReturns("{\"state\":\"insufficient_keys\",\"quantity\":2,\"keys\":[]}");
    assertThat(service.deliver(ORDER))
        .isEqualTo(InstantDeliveryService.Outcome.WAITING_FOR_KEYS);
    verify(data, never()).rpcAsService(eq("complete_instant_delivery"), any());
  }

  @Test
  void manualListingsAreLeftToTheSeller() throws Exception {
    claimReturns("{\"state\":\"not_instant\"}");
    assertThat(service.deliver(ORDER)).isEqualTo(InstantDeliveryService.Outcome.NOT_INSTANT);
  }

  @Test
  void alreadyDeliveredOrdersAreNotTouched() throws Exception {
    claimReturns("{\"state\":\"not_deliverable\",\"status\":\"delivered\"}");
    assertThat(service.deliver(ORDER))
        .isEqualTo(InstantDeliveryService.Outcome.NOT_DELIVERABLE);
  }

  @Test
  void aLostRaceIsNotAnError() throws Exception {
    claimReturns(readyClaim("PLAIN-LEGACY-KEY-1"));
    when(data.rpcAsService(eq("complete_instant_delivery"), any()))
        .thenReturn(MAPPER.readTree("false"));
    assertThat(service.deliver(ORDER))
        .isEqualTo(InstantDeliveryService.Outcome.NOT_DELIVERABLE);
  }

  @Test
  void databaseErrorsNeverEscape() {
    when(data.rpcAsService(eq("claim_order_keys"), any()))
        .thenThrow(new SellerException(502, "DATABASE_ERROR", "Database request failed."));
    assertThat(service.deliver(ORDER)).isEqualTo(InstantDeliveryService.Outcome.FAILED);
  }

  @Test
  void ignoresIdsThatAreNotUuids() {
    assertThat(service.deliver("not-a-uuid"))
        .isEqualTo(InstantDeliveryService.Outcome.NOT_DELIVERABLE);
    verify(data, never()).rpcAsService(any(), any());
  }
}
