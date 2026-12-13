package com.ezkey.payment;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;

/**
 * PayHere request hash and notification signature, as documented in the PayHere Checkout API
 * (support.payhere.lk/api-&amp;-mobile-sdk/checkout-api):
 *
 * <pre>
 *   hash   = UPPER(MD5(merchant_id + order_id + amount + currency + UPPER(MD5(merchant_secret))))
 *   md5sig = UPPER(MD5(merchant_id + order_id + payhere_amount + payhere_currency + status_code
 *                      + UPPER(MD5(merchant_secret))))
 * </pre>
 *
 * The amount in the request hash is formatted with exactly two decimals and a dot. The amount in a
 * notification is used exactly as PayHere posted it. MD5 is PayHere's choice, not ours; the
 * secret never leaves the backend and signatures are compared in constant time.
 */
public final class PayHereSigner {

  private PayHereSigner() {}

  /** Two decimals, dot separator, no grouping: {@code 1234.5 -> "1234.50"}. */
  public static String formatAmount(BigDecimal amount) {
    return amount.setScale(2, RoundingMode.HALF_UP).toPlainString();
  }

  /** The {@code hash} field of a checkout request. */
  public static String checkoutHash(
      String merchantId, String orderId, BigDecimal amount, String currency, String merchantSecret) {
    return md5Upper(merchantId + orderId + formatAmount(amount) + currency + md5Upper(merchantSecret));
  }

  /** The {@code md5sig} PayHere must have sent for these notification values. */
  public static String notificationSignature(
      String merchantId,
      String orderId,
      String payhereAmount,
      String payhereCurrency,
      String statusCode,
      String merchantSecret) {
    return md5Upper(
        merchantId + orderId + payhereAmount + payhereCurrency + statusCode
            + md5Upper(merchantSecret));
  }

  /** Constant-time check of a posted {@code md5sig}. */
  public static boolean isValidNotification(
      String merchantId,
      String orderId,
      String payhereAmount,
      String payhereCurrency,
      String statusCode,
      String md5sig,
      String merchantSecret) {
    if (md5sig == null || merchantSecret == null || merchantSecret.isEmpty()) {
      return false;
    }
    String expected =
        notificationSignature(
            merchantId, orderId, payhereAmount, payhereCurrency, statusCode, merchantSecret);
    return MessageDigest.isEqual(
        expected.getBytes(StandardCharsets.US_ASCII),
        md5sig.trim().toUpperCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII));
  }

  static String md5Upper(String value) {
    try {
      MessageDigest md5 = MessageDigest.getInstance("MD5");
      return HexFormat.of()
          .withUpperCase()
          .formatHex(md5.digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
