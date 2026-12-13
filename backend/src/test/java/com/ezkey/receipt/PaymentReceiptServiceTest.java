package com.ezkey.receipt;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PaymentReceiptServiceTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final String PAYMENT = "22222222-2222-2222-2222-222222222222";
  private static final String ORDER = "11111111-1111-1111-1111-111111111111";
  private static final String LISTING = "33333333-3333-3333-3333-333333333333";
  private static final String BUYER = "44444444-4444-4444-4444-444444444444";
  private static final String SELLER = "55555555-5555-5555-5555-555555555555";

  private SellerDataClient data;
  private ReceiptMailer mailer;
  private PaymentReceiptService service;

  private static JsonNode json(String s) throws Exception {
    return MAPPER.readTree(s);
  }

  @BeforeEach
  void setUp() throws Exception {
    AppProperties props = new AppProperties();
    props.setSiteUrl("https://ezkey.lk");
    data = mock(SellerDataClient.class);
    mailer = mock(ReceiptMailer.class);
    when(mailer.isConfigured()).thenReturn(true);
    service = new PaymentReceiptService(data, mailer, props);

    when(data.firstRow(eq("orders"), contains(ORDER))).thenReturn(json(
        "{\"id\":\"" + ORDER + "\",\"order_number\":\"ORD-3f9a2c1e\",\"buyer_id\":\"" + BUYER
            + "\",\"seller_id\":\"" + SELLER + "\",\"listing_id\":\"" + LISTING
            + "\",\"quantity\":1,\"unit_price\":29.99,\"total_price\":29.99,\"status\":\"delivered\"}"));
    when(data.firstRow(eq("listings"), contains(LISTING))).thenReturn(json(
        "{\"title\":\"Elden Ring\",\"platform\":\"steam\",\"region\":\"global\","
            + "\"delivery_type\":\"instant\",\"thumbnail_url\":null,\"images\":[\"/uploads/listings/a.jpg\"]}"));
    when(data.firstRow(eq("profiles"), contains("select=email"))).thenReturn(json(
        "{\"email\":\"kalana@example.com\",\"display_name\":\"Kalana Nilanka\",\"username\":\"kalana\"}"));
    when(data.firstRow(eq("profiles"), contains("select=display_name,username&id=eq." + SELLER)))
        .thenReturn(json("{\"display_name\":\"Nova\",\"username\":\"nova\"}"));
    when(data.firstRow(eq("vendor_details"), contains(SELLER)))
        .thenReturn(json("{\"business_name\":\"NovaKeys Store\"}"));
  }

  private void claimSucceeds() throws Exception {
    when(data.patch(eq("payments"), contains("receipt_sent_at=is.null"), any())).thenReturn(json(
        "[{\"id\":\"" + PAYMENT + "\",\"order_id\":\"" + ORDER + "\",\"amount\":29.99,"
            + "\"currency\":\"USD\",\"transaction_ref\":\"320027150501\",\"gateway_method\":\"VISA\","
            + "\"paid_at\":\"2026-12-13T10:12:00.123456+00:00\",\"receipt_attempts\":0}]"));
  }

  @Test
  void sendsTheReceiptToTheRegisteredEmailAndMarksItSent() throws Exception {
    claimSucceeds();

    assertThat(service.send(PAYMENT)).isTrue();

    verify(mailer).send(eq("kalana@example.com"), eq("Your EZKEY receipt for order ORD-3f9a2c1e"),
        argThat(html -> html.contains("320027150501") && html.contains("NovaKeys Store")
            && html.contains("INV-3f9a2c1e") && html.contains("https://ezkey.lk/uploads/listings/a.jpg")),
        anyString());
    verify(data).patch(eq("payments"), eq("id=eq." + PAYMENT),
        argThat(body -> ((Map<?, ?>) body).get("receipt_sent_at") != null));
  }

  @Test
  void aReceiptAlreadySentOrBeingSentIsNotSentAgain() throws Exception {
    when(data.patch(eq("payments"), contains("receipt_sent_at=is.null"), any())).thenReturn(json("[]"));

    assertThat(service.send(PAYMENT)).isFalse();

    verify(mailer, never()).send(anyString(), anyString(), anyString(), anyString());
  }

  @Test
  void aFailedSendReleasesTheClaimAndCountsTheAttempt() throws Exception {
    claimSucceeds();
    doThrow(new RuntimeException("Connection refused")).when(mailer)
        .send(anyString(), anyString(), anyString(), anyString());

    assertThat(service.send(PAYMENT)).isFalse();

    verify(data).patch(eq("payments"), eq("id=eq." + PAYMENT), argThat(body -> {
      Map<?, ?> m = (Map<?, ?>) body;
      return m.containsKey("receipt_claimed_at") && m.get("receipt_claimed_at") == null
          && Integer.valueOf(1).equals(m.get("receipt_attempts"))
          && "Connection refused".equals(m.get("receipt_error"));
    }));
  }

  @Test
  void nothingHappensWhenEmailIsNotConfigured() throws Exception {
    when(mailer.isConfigured()).thenReturn(false);

    assertThat(service.send(PAYMENT)).isFalse();

    verify(data, never()).patch(anyString(), anyString(), any());
  }

  @Test
  void storeNameFallsBackLikeThePublicStorePage() throws Exception {
    assertThat(PaymentReceiptService.storeName(json("{\"business_name\":\" \"}"),
        json("{\"display_name\":null,\"username\":\"nova\"}"))).isEqualTo("nova");
    assertThat(PaymentReceiptService.storeName(null, null)).isEqualTo("EZKEY seller");
  }
}
