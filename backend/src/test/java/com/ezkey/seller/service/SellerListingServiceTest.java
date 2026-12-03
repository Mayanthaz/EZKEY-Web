package com.ezkey.seller.service;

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

import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.dto.CreateListingRequest;
import com.ezkey.seller.dto.UpdateListingRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class SellerListingServiceTest {

  static final String SELLER = "11111111-1111-1111-1111-111111111111";
  static final String LISTING = "22222222-2222-2222-2222-222222222222";
  static final ObjectMapper MAPPER = new ObjectMapper();

  private final SellerDataClient data = mock(SellerDataClient.class);
  private final KeyEncryptionService crypto =
      new KeyEncryptionService("0123456789abcdef0123456789abcdef-test-only");
  private final SellerListingService service = new SellerListingService(data, crypto);

  static JsonNode json(String value) throws Exception {
    return MAPPER.readTree(value);
  }

  private static JsonNode listingRow(String status) throws Exception {
    return json("{\"id\":\"" + LISTING + "\",\"seller_id\":\"" + SELLER + "\",\"title\":\"Elden Ring\","
        + "\"slug\":\"elden-ring-ab12\",\"description\":\"desc\",\"short_description\":null,"
        + "\"price\":59.99,\"original_price\":null,\"platform\":\"steam\",\"delivery_type\":\"instant\","
        + "\"status\":\"" + status + "\",\"images\":[\"/uploads/listings/a.png\"],"
        + "\"thumbnail_url\":\"/uploads/listings/a.png\",\"stock_count\":2,\"sold_count\":0,"
        + "\"view_count\":7,\"created_at\":\"t\",\"updated_at\":\"t\","
        + "\"category\":{\"slug\":\"game-keys\",\"name\":\"Game Keys\"}}");
  }

  private static CreateListingRequest create(List<String> keys) {
    return new CreateListingRequest("Elden Ring", "A long enough description", null,
        new BigDecimal("59.99"), null, "game-keys", "steam", null, "instant",
        List.of("/uploads/listings/a.png"), keys);
  }

  @Test
  void responseKeepsTheOldFieldNames() throws Exception {
    Map<String, Object> listing = SellerListingService.toListing(listingRow("active"));
    assertThat(listing)
        .containsEntry("views", 7)
        .containsEntry("category_slug", "game-keys")
        .containsEntry("category_name", "Game Keys")
        .containsEntry("short_description", "")
        .containsKeys("price", "original_price", "thumbnail_url", "stock_count", "sold_count");
  }

  @Test
  void everyReadIsLimitedToTheSignedInSeller() throws Exception {
    when(data.rows(eq("listings"), anyString())).thenReturn(json("[]"));
    service.list(SELLER);
    service.get(SELLER, LISTING);
    verify(data).rows(eq("listings"), contains("seller_id=eq." + SELLER));
    verify(data).firstRow(eq("listings"), contains("seller_id=eq." + SELLER));
  }

  @Test
  void anotherSellersListingIsNotFound() {
    // firstRow returns null: the listing does not belong to this seller.
    assertThat(service.get(SELLER, LISTING)).isNull();
    assertThat(service.update(SELLER, LISTING, new UpdateListingRequest())).isNull();
    assertThatThrownBy(() -> service.addKeys(SELLER, LISTING, List.of("KEY-1")))
        .isInstanceOfSatisfying(SellerException.class, e -> assertThat(e.getStatus()).isEqualTo(404));
    verify(data, never()).insert(eq("listing_keys"), any());
  }

  @Test
  void nonUuidIdsNeverReachTheDatabase() {
    assertThat(service.get(SELLER, "1&select=*")).isNull();
    assertThat(service.delete(SELLER, "x,y")).isFalse();
    verify(data, never()).firstRow(anyString(), anyString());
  }

  @Test
  @SuppressWarnings("unchecked")
  void initialKeysAreStoredEncryptedOnly() throws Exception {
    when(data.firstRow(eq("categories"), anyString())).thenReturn(json("{\"id\":\"cat-1\"}"));
    when(data.insert(eq("listings"), any())).thenReturn(json("[{\"id\":\"" + LISTING + "\"}]"));
    when(data.insert(eq("listing_keys"), any())).thenReturn(json("[]"));

    service.create(SELLER, create(List.of("AAAA-BBBB-CCCC-DDDD", "EEEE-FFFF-GGGG-HHHH")));

    ArgumentCaptor<Map<String, Object>> listing = ArgumentCaptor.forClass(Map.class);
    verify(data).insert(eq("listings"), listing.capture());
    assertThat(listing.getValue())
        .containsEntry("seller_id", SELLER)
        .containsEntry("stock_count", 2)
        .containsEntry("status", "active");

    ArgumentCaptor<List<Map<String, Object>>> keys = ArgumentCaptor.forClass(List.class);
    verify(data).insert(eq("listing_keys"), keys.capture());
    for (Map<String, Object> key : keys.getValue()) {
      String stored = (String) key.get("encrypted_key");
      assertThat(stored).startsWith("v1:").doesNotContain("AAAA").doesNotContain("EEEE");
      assertThat(crypto.decrypt(stored, "listing_key:" + LISTING)).contains("-");
    }
  }

  @Test
  void failedKeyInsertRemovesTheNewListing() throws Exception {
    when(data.firstRow(eq("categories"), anyString())).thenReturn(json("{\"id\":\"cat-1\"}"));
    when(data.insert(eq("listings"), any())).thenReturn(json("[{\"id\":\"" + LISTING + "\"}]"));
    when(data.insert(eq("listing_keys"), any()))
        .thenThrow(new SellerException(502, "DATABASE_ERROR", "Database request failed."));

    assertThatThrownBy(() -> service.create(SELLER, create(List.of("AAAA-BBBB"))))
        .isInstanceOf(SellerException.class);
    verify(data).delete("listings", "id=eq." + LISTING + "&seller_id=eq." + SELLER);
  }

  @Test
  void unknownCategoryIsAValidationError() {
    assertThatThrownBy(() -> service.create(SELLER, create(null)))
        .isInstanceOfSatisfying(SellerException.class, e -> {
          assertThat(e.getStatus()).isEqualTo(400);
          assertThat(e.getCode()).isEqualTo("VALIDATION_ERROR");
          assertThat(e.getDetails()).containsKey("category_slug");
        });
    verify(data, never()).insert(eq("listings"), any());
  }

  @Test
  void keysCannotBeStoredWithoutEncryption() throws Exception {
    SellerListingService noCrypto = new SellerListingService(data, new KeyEncryptionService(""));
    assertThatThrownBy(() -> noCrypto.create(SELLER, create(List.of("AAAA-BBBB"))))
        .isInstanceOfSatisfying(SellerException.class, e -> assertThat(e.getStatus()).isEqualTo(503));
    verify(data, never()).insert(anyString(), any());
  }

  @Test
  void keyVaultOnlyReturnsMaskedKeys() throws Exception {
    when(data.firstRow(eq("listings"), anyString())).thenReturn(listingRow("active"));
    String stored = crypto.encrypt("ABCD-EFGH-IJKL-WXYZ", "listing_key:" + LISTING);
    when(data.rows(eq("listing_keys"), anyString())).thenReturn(json(
        "[{\"id\":\"k1\",\"encrypted_key\":\"" + stored + "\",\"status\":\"available\",\"created_at\":\"t\"},"
            + "{\"id\":\"k2\",\"encrypted_key\":\"legacy\",\"status\":\"sold\",\"created_at\":\"t\"}]"));

    Map<String, Object> summary = service.keySummary(SELLER, LISTING);

    assertThat(summary).containsEntry("total", 2).containsEntry("available", 1).containsEntry("sold", 1);
    assertThat(MAPPER.writeValueAsString(summary))
        .contains("ABCD-••••-••••-WXYZ")
        .doesNotContain("EFGH")
        .doesNotContain(stored);
  }

  @Test
  void removedListingsCannotBeRevivedByAnUpdate() throws Exception {
    UpdateListingRequest body = new UpdateListingRequest();
    body.setStatus("active");
    // The ownership read excludes removed listings, so nothing is patched.
    assertThat(service.update(SELLER, LISTING, body)).isNull();
    verify(data).firstRow(eq("listings"), contains("status=neq.removed"));
    verify(data, never()).patch(anyString(), anyString(), any());
  }

  @Test
  void slugMatchesTheTypeScriptFormat() {
    assertThat(service.slugFor("Elden Ring: Deluxe Edition!")).matches("elden-ring-deluxe-edition-[a-z0-9]{4}");
  }
}
