package com.ezkey.receipt;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Everything printed on a payment receipt, read from the database rows of one paid order:
 *
 * <ul>
 *   <li>{@code payments}: amount, currency, transaction_ref (PayHere payment id), gateway_method,
 *       paid_at
 *   <li>{@code orders}: order_number, quantity, unit_price, total_price, status
 *   <li>{@code listings}: title, platform, region, delivery_type, thumbnail_url / images
 *   <li>{@code profiles} (buyer): email (the address they registered with), display_name,
 *       username
 *   <li>{@code vendor_details.business_name} (seller's store name), else the seller's profile
 *       name, the same fallback as the public store page
 * </ul>
 */
public record PaymentReceipt(
    String paymentId,
    String orderId,
    String orderNumber,
    String paymentReference,
    String gatewayMethod,
    BigDecimal amountPaid,
    String currency,
    Instant paidAt,
    String orderStatus,
    String productTitle,
    String platform,
    String region,
    String deliveryType,
    String productImageUrl,
    int quantity,
    BigDecimal unitPrice,
    BigDecimal lineTotal,
    String sellerStoreName,
    String buyerName,
    String buyerEmail) {

  /** INV- plus the order number without its ORD- prefix, e.g. INV-3f9a2c1e. */
  public String invoiceNumber() {
    String number = orderNumber == null ? "" : orderNumber;
    return "INV-" + (number.startsWith("ORD-") ? number.substring(4) : number);
  }

  /** The key or account is already in the buyer's vault (instant delivery ran). */
  public boolean delivered() {
    return "delivered".equals(orderStatus) || "completed".equals(orderStatus);
  }
}
