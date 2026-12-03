package com.ezkey.seller.service;

import static com.ezkey.seller.service.SellerListingServiceTest.json;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.dto.PayoutRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import java.math.BigDecimal;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class SellerFinanceServiceTest {

  private static final String SELLER = SellerListingServiceTest.SELLER;

  private final SellerDataClient data = mock(SellerDataClient.class);
  private final KeyEncryptionService crypto =
      new KeyEncryptionService("0123456789abcdef0123456789abcdef-test-only");
  private final SellerFinanceService finance =
      new SellerFinanceService(data, new SellerOrderService(data), crypto);

  private static PayoutRequest payout(String amount) {
    return new PayoutRequest(new BigDecimal(amount), "bank_transfer", "Chase 1234 5678 4821");
  }

  @Test
  void balanceIsTheRealReleasedBalanceWithNoBonus() throws Exception {
    when(data.firstRow(eq("profiles"), anyString())).thenReturn(json("{\"balance\":0}"));
    when(data.rows(eq("orders"), anyString())).thenReturn(json(
        "[{\"status\":\"delivered\",\"total_price\":100,\"platform_fee\":5},"
            + "{\"status\":\"completed\",\"total_price\":50,\"platform_fee\":2.5}]"));
    when(data.rows(eq("withdrawals"), anyString())).thenReturn(json("[]"));

    Map<String, Object> result = finance.payouts(SELLER);

    // Nothing is withdrawable until escrow is released into profiles.balance.
    assertThat(result.get("availableBalance")).isEqualTo(new BigDecimal("0.00"));
    assertThat(result.get("pendingEscrow")).isEqualTo(new BigDecimal("95.00"));
    assertThat(result.get("totalEarned")).isEqualTo(new BigDecimal("142.50"));
  }

  @Test
  void cannotWithdrawMoreThanTheBalance() throws Exception {
    when(data.firstRow(eq("profiles"), anyString())).thenReturn(json("{\"balance\":40.5}"));

    assertThatThrownBy(() -> finance.requestPayout(SELLER, payout("50")))
        .isInstanceOfSatisfying(SellerException.class, e -> {
          assertThat(e.getStatus()).isEqualTo(400);
          assertThat(e.getMessage())
              .isEqualTo("Insufficient available balance. Requested: $50.00, Available: $40.50");
        });
    verify(data, never()).patch(anyString(), anyString(), any());
    verify(data, never()).insert(anyString(), any());
  }

  @Test
  @SuppressWarnings("unchecked")
  void deductsWithAnOptimisticLockAndRetriesWhenTheBalanceMoved() throws Exception {
    when(data.firstRow(eq("profiles"), anyString()))
        .thenReturn(json("{\"balance\":100}"), json("{\"balance\":80}"));
    // First conditional update loses a race (balance changed), second one wins.
    when(data.patch(eq("profiles"), anyString(), any()))
        .thenReturn(json("[]"), json("[{\"balance\":60}]"));
    when(data.insert(eq("withdrawals"), any())).thenReturn(json(
        "[{\"id\":\"w1\",\"seller_id\":\"" + SELLER + "\",\"amount\":20,"
            + "\"payment_method\":\"bank_transfer\",\"status\":\"pending\",\"created_at\":\"t\"}]"));

    Map<String, Object> result = finance.requestPayout(SELLER, payout("20"));

    verify(data).patch(eq("profiles"), eq("id=eq." + SELLER + "&balance=eq.100"), any());
    ArgumentCaptor<Map<String, Object>> second = ArgumentCaptor.forClass(Map.class);
    verify(data).patch(eq("profiles"), eq("id=eq." + SELLER + "&balance=eq.80"), second.capture());
    assertThat(second.getValue()).containsEntry("balance", new BigDecimal("60.00"));
    assertThat(result).containsEntry("status", "pending");
  }

  @Test
  @SuppressWarnings("unchecked")
  void destinationIsStoredEncryptedAndReturnedMasked() throws Exception {
    when(data.firstRow(eq("profiles"), anyString())).thenReturn(json("{\"balance\":100}"));
    when(data.patch(eq("profiles"), anyString(), any())).thenReturn(json("[{}]"));
    ArgumentCaptor<Map<String, Object>> row = ArgumentCaptor.forClass(Map.class);
    when(data.insert(eq("withdrawals"), row.capture())).thenAnswer(inv -> json(
        "[{\"id\":\"w1\",\"amount\":20,\"payment_method\":\"bank_transfer\",\"status\":\"pending\","
            + "\"account_reference\":\"" + row.getValue().get("account_reference") + "\"}]"));

    Map<String, Object> result = finance.requestPayout(SELLER, payout("20"));

    assertThat((String) row.getValue().get("account_reference")).startsWith("v1:");
    assertThat(result.get("destination")).isEqualTo("•••• 4821");
  }

  @Test
  void failedPayoutInsertGivesTheMoneyBack() throws Exception {
    when(data.firstRow(eq("profiles"), anyString()))
        .thenReturn(json("{\"balance\":100}"), json("{\"balance\":80}"));
    when(data.patch(eq("profiles"), anyString(), any())).thenReturn(json("[{}]"));
    when(data.insert(eq("withdrawals"), any()))
        .thenThrow(new SellerException(502, "DATABASE_ERROR", "Database request failed."));

    assertThatThrownBy(() -> finance.requestPayout(SELLER, payout("20")))
        .isInstanceOf(SellerException.class);

    // Deducted 20 (100 -> 80), then refunded (80 -> 100).
    verify(data).patch(eq("profiles"), contains("balance=eq.100"),
        eq(Map.of("balance", new BigDecimal("80.00"))));
    verify(data).patch(eq("profiles"), contains("balance=eq.80"),
        eq(Map.of("balance", new BigDecimal("100.00"))));
    verify(data, times(2)).patch(eq("profiles"), anyString(), any());
  }

  @Test
  void payoutStatusesMapOntoThePayoutsPage() {
    assertThat(SellerFinanceService.payoutStatus("paid")).isEqualTo("completed");
    assertThat(SellerFinanceService.payoutStatus("approved")).isEqualTo("processing");
    assertThat(SellerFinanceService.payoutStatus("rejected")).isEqualTo("failed");
    assertThat(SellerFinanceService.payoutStatus("pending")).isEqualTo("pending");
    assertThat(SellerFinanceService.maskDestination("jane@example.com")).isEqualTo("ja•••@example.com");
  }
}
