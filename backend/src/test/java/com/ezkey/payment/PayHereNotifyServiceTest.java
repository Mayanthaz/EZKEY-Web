package com.ezkey.payment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.security.SellerRateLimiter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PayHereNotifyServiceTest {

  private static final String MERCHANT = "1239954";
  private static final String SECRET = "unit-test-secret";
  private static final String ORDER = "11111111-1111-1111-1111-111111111111";
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private SellerDataClient data;
  private PaymentSettlementService settlement;
  private PayHereApiClient api;
  private PayHereNotifyService service;
  private AppProperties props;
  private WalletTopUpService topUps;

  @BeforeEach
  void setUp() throws Exception {
    props = new AppProperties();
    props.getPayhere().setMerchantId(MERCHANT);
    props.getPayhere().setMerchantSecret(SECRET);
    data = mock(SellerDataClient.class);
    settlement = mock(PaymentSettlementService.class);
    api = mock(PayHereApiClient.class);
    topUps = new WalletTopUpService(
        props, data, mock(SellerRateLimiter.class), api, mock(CheckoutService.class),
        mock(BillingDetailsStore.class));
    service = new PayHereNotifyService(props, data, settlement, api, topUps);

    when(settlement.order(ORDER)).thenReturn(json(
        "{\"id\":\"" + ORDER + "\",\"status\":\"pending\",\"total_price\":25.5}"));
    when(settlement.payherePayment(ORDER)).thenReturn(pendingPayment());
    when(settlement.markPaid(any(), any(), anyString(), any(), any()))
        .thenReturn(PaymentSettlementService.PaidOutcome.CONFIRMED);
  }

  private static JsonNode json(String s) throws Exception {
    return MAPPER.readTree(s);
  }

  private static JsonNode pendingPayment() throws Exception {
    return json("{\"id\":\"22222222-2222-2222-2222-222222222222\",\"order_id\":\"" + ORDER
        + "\",\"amount\":25.50,\"currency\":\"USD\",\"status\":\"pending\"}");
  }

  /** A notification signed the way PayHere signs it. */
  private static Map<String, String> notification(String amount, String currency, String status) {
    return notification(ORDER, amount, currency, status);
  }

  private static Map<String, String> notification(
      String orderId, String amount, String currency, String status) {
    Map<String, String> p = new HashMap<>();
    p.put("merchant_id", MERCHANT);
    p.put("order_id", orderId);
    p.put("payment_id", "320025071278");
    p.put("payhere_amount", amount);
    p.put("payhere_currency", currency);
    p.put("status_code", status);
    p.put("method", "VISA");
    p.put("md5sig", PayHereSigner.notificationSignature(
        MERCHANT, orderId, amount, currency, status, SECRET));
    return p;
  }

  @Test
  void validSuccessMarksTheOrderPaid() {
    assertThat(service.handle(notification("25.50", "USD", "2"), "1.2.3.4"))
        .isEqualTo(PayHereNotifyService.Result.OK);
    verify(settlement).markPaid(any(), any(), eq("320025071278"), eq("VISA"), any());
  }

  @Test
  void forgedSignatureIsRejectedWithoutTouchingTheOrder() {
    Map<String, String> p = notification("25.50", "USD", "2");
    p.put("md5sig", "00000000000000000000000000000000");
    assertThat(service.handle(p, "6.6.6.6")).isEqualTo(PayHereNotifyService.Result.BAD_REQUEST);
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
    verify(settlement, never()).order(anyString());
  }

  @Test
  void signatureMadeWithAnotherSecretIsRejected() {
    Map<String, String> p = notification("25.50", "USD", "2");
    p.put("md5sig", PayHereSigner.notificationSignature(MERCHANT, ORDER, "25.50", "USD", "2", "guess"));
    assertThat(service.handle(p, "6.6.6.6")).isEqualTo(PayHereNotifyService.Result.BAD_REQUEST);
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void otherMerchantIsRejected() {
    Map<String, String> p = notification("25.50", "USD", "2");
    p.put("merchant_id", "9999999");
    assertThat(service.handle(p, "6.6.6.6")).isEqualTo(PayHereNotifyService.Result.BAD_REQUEST);
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void underpaymentIsFlaggedNotConfirmed() {
    // Correctly signed, but for less money than the order costs.
    assertThat(service.handle(notification("1.00", "USD", "2"), "1.2.3.4"))
        .isEqualTo(PayHereNotifyService.Result.OK);
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
    verify(data).patch(eq("payments"), contains("22222222-2222-2222-2222-222222222222"),
        anyMap());
  }

  @Test
  void wrongCurrencyIsFlaggedNotConfirmed() {
    assertThat(service.handle(notification("25.50", "LKR", "2"), "1.2.3.4"))
        .isEqualTo(PayHereNotifyService.Result.OK);
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void duplicateSuccessDoesNothing() throws Exception {
    when(settlement.payherePayment(ORDER)).thenReturn(json(
        "{\"id\":\"22222222-2222-2222-2222-222222222222\",\"amount\":25.50,\"currency\":\"USD\","
            + "\"status\":\"succeeded\"}"));
    service.handle(notification("25.50", "USD", "2"), "1.2.3.4");
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void failedPaymentReleasesTheOrder() {
    when(settlement.cancelUnpaid(eq(ORDER), anyString(), eq("failed"))).thenReturn(true);
    service.handle(notification("25.50", "USD", "-2"), "1.2.3.4");
    verify(settlement).cancelUnpaid(eq(ORDER), anyString(), eq("failed"));
  }

  @Test
  void lateFailureNeverUndoesASuccess() throws Exception {
    when(settlement.payherePayment(ORDER)).thenReturn(json(
        "{\"id\":\"22222222-2222-2222-2222-222222222222\",\"amount\":25.50,\"currency\":\"USD\","
            + "\"status\":\"succeeded\"}"));
    service.handle(notification("25.50", "USD", "-1"), "1.2.3.4");
    verify(settlement, never()).cancelUnpaid(anyString(), anyString(), anyString());
  }

  @Test
  void retrievalApiDisagreementBlocksConfirmation() {
    when(api.isEnabled()).thenReturn(true);
    when(api.findPayments(ORDER)).thenReturn(new PayHereApiClient.Lookup(true, List.of(
        new PayHereApiClient.RemotePayment(
            "320025071278", ORDER, "RECEIVED", new BigDecimal("1.00"), "USD"))));
    service.handle(notification("25.50", "USD", "2"), "1.2.3.4");
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void retrievalApiAgreementConfirms() {
    when(api.isEnabled()).thenReturn(true);
    when(api.findPayments(ORDER)).thenReturn(new PayHereApiClient.Lookup(true, List.of(
        new PayHereApiClient.RemotePayment(
            "320025071278", ORDER, "RECEIVED", new BigDecimal("25.5"), "USD"))));
    service.handle(notification("25.50", "USD", "2"), "1.2.3.4");
    verify(settlement).markPaid(any(), any(), eq("320025071278"), any(), any());
  }

  @Test
  void unknownOrderIsAcknowledgedButIgnored() {
    Map<String, String> p = notification("25.50", "USD", "2");
    String other = "33333333-3333-3333-3333-333333333333";
    p.put("order_id", other);
    p.put("md5sig", PayHereSigner.notificationSignature(MERCHANT, other, "25.50", "USD", "2", SECRET));
    assertThat(service.handle(p, "1.2.3.4")).isEqualTo(PayHereNotifyService.Result.OK);
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void notConfiguredRefusesEverything() {
    AppProperties empty = new AppProperties();
    PayHereNotifyService unconfigured = new PayHereNotifyService(empty, data, settlement, api, topUps);
    assertThat(unconfigured.handle(notification("25.50", "USD", "2"), "1.2.3.4"))
        .isEqualTo(PayHereNotifyService.Result.NOT_CONFIGURED);
  }

  // ------------------------------------------------------------------ wallet top-ups

  private static final String TOP_UP = "44444444-4444-4444-4444-444444444444";
  private static final String TOP_UP_ORDER = WalletTopUpService.ORDER_PREFIX + TOP_UP;

  private void pendingTopUp(String status) throws Exception {
    when(data.firstRow(eq("wallet_top_ups"), contains("id=eq." + TOP_UP))).thenReturn(json(
        "{\"id\":\"" + TOP_UP + "\",\"user_id\":\"55555555-5555-5555-5555-555555555555\","
            + "\"reference\":\"TOP-ABC\",\"amount\":50.00,\"currency\":\"USD\","
            + "\"status\":\"" + status + "\"}"));
    when(data.rpcAsService(eq("credit_wallet_top_up"), any()))
        .thenReturn(json("{\"outcome\":\"credited\",\"balance\":360}"));
  }

  @Test
  void paidTopUpIsCreditedNotTreatedAsAnOrder() throws Exception {
    pendingTopUp("pending");
    assertThat(service.handle(notification(TOP_UP_ORDER, "50.00", "USD", "2"), "1.2.3.4"))
        .isEqualTo(PayHereNotifyService.Result.OK);
    verify(data).rpcAsService(eq("credit_wallet_top_up"), any());
    verify(settlement, never()).order(anyString());
    verify(settlement, never()).markPaid(any(), any(), anyString(), any(), any());
  }

  @Test
  void underpaidTopUpIsFlaggedNotCredited() throws Exception {
    pendingTopUp("pending");
    service.handle(notification(TOP_UP_ORDER, "5.00", "USD", "2"), "1.2.3.4");
    verify(data, never()).rpcAsService(eq("credit_wallet_top_up"), any());
    verify(data).patch(eq("wallet_top_ups"), contains(TOP_UP), anyMap());
  }

  @Test
  void forgedTopUpIsRejected() throws Exception {
    pendingTopUp("pending");
    Map<String, String> p = notification(TOP_UP_ORDER, "50.00", "USD", "2");
    p.put("md5sig", PayHereSigner.notificationSignature(
        MERCHANT, TOP_UP_ORDER, "50.00", "USD", "2", "guess"));
    assertThat(service.handle(p, "6.6.6.6")).isEqualTo(PayHereNotifyService.Result.BAD_REQUEST);
    verify(data, never()).rpcAsService(eq("credit_wallet_top_up"), any());
  }

  @Test
  void duplicateTopUpNotificationDoesNotCreditTwice() throws Exception {
    pendingTopUp("succeeded");
    service.handle(notification(TOP_UP_ORDER, "50.00", "USD", "2"), "1.2.3.4");
    verify(data, never()).rpcAsService(eq("credit_wallet_top_up"), any());
  }

  @Test
  void cancelledTopUpOnlyClosesAPendingRow() throws Exception {
    pendingTopUp("pending");
    service.handle(notification(TOP_UP_ORDER, "50.00", "USD", "-1"), "1.2.3.4");
    verify(data).patch(eq("wallet_top_ups"), contains("status=eq.pending"), anyMap());
    verify(data, never()).rpcAsService(eq("credit_wallet_top_up"), any());
  }

  @Test
  void topUpNotConfirmedByRetrievalApiIsNotCredited() throws Exception {
    pendingTopUp("pending");
    when(api.isEnabled()).thenReturn(true);
    when(api.findPayments(TOP_UP_ORDER)).thenReturn(new PayHereApiClient.Lookup(true, List.of()));
    service.handle(notification(TOP_UP_ORDER, "50.00", "USD", "2"), "1.2.3.4");
    verify(data, never()).rpcAsService(eq("credit_wallet_top_up"), any());
  }
}
