package com.ezkey.payment;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/** Reference values computed independently with Python's hashlib from PayHere's formulas. */
class PayHereSignerTest {

  private static final String SECRET = "TestSecret123";
  private static final String ORDER = "11111111-1111-1111-1111-111111111111";

  @Test
  void checkoutHashMatchesPayHereFormula() {
    assertThat(PayHereSigner.checkoutHash(
            "1211149", "ItemNo12345", new BigDecimal("1000"), "LKR", SECRET))
        .isEqualTo("9014CAE8FE28FED7B82EDC2F69E36259");
  }

  @Test
  void amountAlwaysHasTwoDecimalsWithDot() {
    assertThat(PayHereSigner.formatAmount(new BigDecimal("1000"))).isEqualTo("1000.00");
    assertThat(PayHereSigner.formatAmount(new BigDecimal("1234567.5"))).isEqualTo("1234567.50");
    assertThat(PayHereSigner.formatAmount(new BigDecimal("0.005"))).isEqualTo("0.01");
  }

  @Test
  void validNotificationSignatureIsAccepted() {
    assertThat(PayHereSigner.isValidNotification(
            "1211149", ORDER, "25.50", "USD", "2", "C8D107BAAF405AD3A31793E820724CF8", SECRET))
        .isTrue();
    // PayHere sends upper case, but case must not matter.
    assertThat(PayHereSigner.isValidNotification(
            "1211149", ORDER, "25.50", "USD", "2", "c8d107baaf405ad3a31793e820724cf8", SECRET))
        .isTrue();
  }

  @Test
  void anyTamperedFieldBreaksTheSignature() {
    String sig = "C8D107BAAF405AD3A31793E820724CF8";
    assertThat(PayHereSigner.isValidNotification("1211149", ORDER, "1.00", "USD", "2", sig, SECRET))
        .isFalse();
    assertThat(PayHereSigner.isValidNotification("1211149", ORDER, "25.50", "LKR", "2", sig, SECRET))
        .isFalse();
    assertThat(PayHereSigner.isValidNotification("1211149", ORDER, "25.50", "USD", "0", sig, SECRET))
        .isFalse();
    assertThat(PayHereSigner.isValidNotification(
            "1211149", "22222222-2222-2222-2222-222222222222", "25.50", "USD", "2", sig, SECRET))
        .isFalse();
    assertThat(PayHereSigner.isValidNotification("1211149", ORDER, "25.50", "USD", "2", sig, "x"))
        .isFalse();
    assertThat(PayHereSigner.isValidNotification("1211149", ORDER, "25.50", "USD", "2", null, SECRET))
        .isFalse();
    assertThat(PayHereSigner.isValidNotification("1211149", ORDER, "25.50", "USD", "2", sig, ""))
        .isFalse();
  }
}
