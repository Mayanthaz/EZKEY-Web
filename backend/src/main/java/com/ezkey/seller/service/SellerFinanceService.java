package com.ezkey.seller.service;

import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.dto.PayoutRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Port of {@code getSellerPayouts}, {@code requestSellerPayout} and {@code getSellerStats} from
 * {@code lib/seller/store.ts}, using real data.
 *
 * <p>Changed on purpose (security): the withdrawable balance is {@code profiles.balance}, which the
 * database credits only when a buyer confirms delivery and escrow is released
 * ({@code confirm_delivery}). The old fixed $2,450.25 bonus and the "delivered but not yet
 * released" money no longer count as withdrawable. A payout request deducts the amount with a
 * conditional update, so two requests at the same moment cannot spend the same money.
 *
 * <p>The payout destination (bank or e-mail details) is stored encrypted in
 * {@code withdrawals.account_reference} and only returned masked.
 */
@Service
public class SellerFinanceService {

  private static final Logger log = LoggerFactory.getLogger(SellerFinanceService.class);
  private static final int MAX_BALANCE_ATTEMPTS = 3;
  private static final Set<String> ESCROW_HELD = Set.of("paid", "processing", "delivered");
  private static final Set<String> EARNED = Set.of("completed", "delivered");

  private final SellerDataClient data;
  private final SellerOrderService orders;
  private final KeyEncryptionService crypto;
  private final SellerSettingsService settings;
  /** Striped locks (per backend instance, like {@code SellerRateLimiter}). */
  private final Object[] payoutLocks =
      java.util.stream.Stream.generate(Object::new).limit(64).toArray();

  public SellerFinanceService(
      SellerDataClient data, SellerOrderService orders, KeyEncryptionService crypto,
      SellerSettingsService settings) {
    this.data = data;
    this.orders = orders;
    this.crypto = crypto;
    this.settings = settings;
  }

  /** {@code getSellerPayouts}: balances plus the payout history. */
  public Map<String, Object> payouts(String sellerId) {
    Totals totals = totals(sellerId);
    JsonNode rows =
        data.rows("withdrawals",
            "select=id,seller_id,amount,payment_method,account_reference,status,created_at"
                + "&seller_id=eq." + sellerId + "&order=created_at.desc");
    List<Map<String, Object>> payouts = new ArrayList<>();
    rows.forEach(row -> payouts.add(toPayout(row, sellerId)));

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("availableBalance", Rows.cents(balance(sellerId)));
    out.put("pendingEscrow", Rows.cents(totals.pendingEscrow()));
    out.put("totalEarned", Rows.cents(totals.totalEarned()));
    out.put("payouts", payouts);
    return out;
  }

  /**
   * {@code requestSellerPayout}. One request at a time per seller: the "earned from sales" limit is
   * read before the withdrawal row is written, so two parallel requests could otherwise both pass
   * it and cash out balance that came from Add funds or refunds.
   */
  public Map<String, Object> requestPayout(String sellerId, PayoutRequest input) {
    synchronized (payoutLocks[Math.floorMod(sellerId.hashCode(), payoutLocks.length)]) {
      return requestPayoutLocked(sellerId, input);
    }
  }

  private Map<String, Object> requestPayoutLocked(String sellerId, PayoutRequest input) {
    crypto.requireConfigured(); // the destination is stored encrypted; check before moving money
    BigDecimal amount = Rows.cents(input.amount());

    // Pay only to the bank account saved in Settings: a stolen session cannot redirect money
    // to an account typed into the request.
    String destination = settings.savedBankDetails(sellerId);
    if (destination == null || destination.isBlank()) {
      throw SellerException.badRequest(
          "Add your bank details in Settings before requesting a payout.");
    }
    // Only money earned from completed sales can leave EZKEY. Balance added with Add funds
    // (or refunds) can be spent on the marketplace but not cashed out.
    BigDecimal withdrawable = withdrawable(sellerId);
    if (amount.compareTo(withdrawable) > 0) {
      throw SellerException.badRequest(String.format(
          "Only $%.2f of your balance comes from completed sales and can be paid out.",
          Rows.cents(withdrawable)));
    }

    BigDecimal before = deduct(sellerId, amount);

    JsonNode inserted;
    try {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("seller_id", sellerId);
      row.put("amount", amount);
      row.put("payment_method", "bank_transfer");
      row.put("account_reference", crypto.encrypt(destination, destinationContext(sellerId)));
      row.put("status", "pending"); // waits for an admin to process it
      inserted = data.insert("withdrawals", row);
    } catch (RuntimeException e) {
      refund(sellerId, amount);
      throw e;
    }
    if (!inserted.isArray() || inserted.isEmpty()) {
      refund(sellerId, amount);
      throw SellerException.badRequest("Failed to process payout request");
    }
    log.info("Payout requested by {}: {} (balance before {})", sellerId, amount, before);
    return toPayout(inserted.get(0), sellerId);
  }

  /** {@code getSellerStats}. */
  public Map<String, Object> stats(String sellerId, List<Map<String, Object>> sellerOrders,
      long activeListings) {
    long pendingOrders = sellerOrders.stream()
        .filter(o -> "paid".equals(o.get("status")) || "pending".equals(o.get("status")))
        .count();
    JsonNode profile = data.firstRow("profiles", "select=rating&id=eq." + sellerId);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("totalRevenue", Rows.cents(totals(sellerId).totalEarned()));
    out.put("activeListings", activeListings);
    out.put("pendingOrders", pendingOrders);
    out.put("sellerRating", Rows.money(profile, "rating"));
    out.put("recentOrders", sellerOrders.stream().limit(5).toList());
    return out;
  }

  // ================================================================ balance

  private BigDecimal balance(String sellerId) {
    return Rows.money(data.firstRow("profiles", "select=balance&id=eq." + sellerId), "balance");
  }

  /**
   * Takes {@code amount} from {@code profiles.balance} only if the balance is still the value just
   * read (optimistic lock). Returns the balance before the deduction.
   */
  private BigDecimal deduct(String sellerId, BigDecimal amount) {
    for (int attempt = 0; attempt < MAX_BALANCE_ATTEMPTS; attempt++) {
      JsonNode profile = data.firstRow("profiles", "select=balance&id=eq." + sellerId);
      String current = Rows.text(profile, "balance");
      BigDecimal available = Rows.money(profile, "balance");
      if (amount.compareTo(available) > 0) {
        throw SellerException.badRequest(String.format(
            "Insufficient available balance. Requested: $%.2f, Available: $%.2f",
            amount, Rows.cents(available)));
      }
      if (current == null) {
        throw SellerException.badRequest("Insufficient available balance.");
      }
      JsonNode updated =
          data.patch("profiles",
              "id=eq." + sellerId + "&balance=eq." + SellerDataClient.enc(current),
              Map.of("balance", available.subtract(amount)));
      if (updated.isArray() && !updated.isEmpty()) {
        return available;
      }
      // The balance changed between read and write (another request); read again.
    }
    throw new SellerException(409, "CONFLICT",
        "Your balance changed while processing. Please try again.");
  }

  /** Gives the amount back after a failed payout insert. */
  private void refund(String sellerId, BigDecimal amount) {
    for (int attempt = 0; attempt < MAX_BALANCE_ATTEMPTS * 2; attempt++) {
      try {
        JsonNode profile = data.firstRow("profiles", "select=balance&id=eq." + sellerId);
        String current = Rows.text(profile, "balance");
        if (current == null) break;
        JsonNode updated =
            data.patch("profiles",
                "id=eq." + sellerId + "&balance=eq." + SellerDataClient.enc(current),
                Map.of("balance", Rows.money(profile, "balance").add(amount)));
        if (updated.isArray() && !updated.isEmpty()) {
          return;
        }
      } catch (RuntimeException e) {
        log.warn("Refund attempt failed for {}: {}", sellerId, e.toString());
      }
    }
    // Money must never silently disappear: make this visible for manual correction.
    log.error("MANUAL CORRECTION NEEDED: could not return {} to seller {} after a failed payout",
        amount, sellerId);
  }

  // ================================================================ helpers

  private record Totals(BigDecimal pendingEscrow, BigDecimal totalEarned) {}

  /** Escrow still held, and lifetime earnings (completed + delivered), from the seller's orders. */
  private Totals totals(String sellerId) {
    BigDecimal held = BigDecimal.ZERO;
    BigDecimal earned = BigDecimal.ZERO;
    for (JsonNode row : orders.moneyRows(sellerId)) {
      String status = Rows.text(row, "status");
      BigDecimal net = SellerOrderService.netEarnings(row);
      if (ESCROW_HELD.contains(status)) held = held.add(net);
      if (EARNED.contains(status)) earned = earned.add(net);
    }
    return new Totals(held, earned);
  }

  /** Net earnings of completed (released) sales minus payouts that were not rejected/cancelled. */
  BigDecimal withdrawable(String sellerId) {
    BigDecimal released = BigDecimal.ZERO;
    for (JsonNode row : orders.moneyRows(sellerId)) {
      if ("completed".equals(Rows.text(row, "status"))) {
        released = released.add(SellerOrderService.netEarnings(row));
      }
    }
    JsonNode paid = data.rows("withdrawals",
        "select=amount,status&seller_id=eq." + sellerId + "&status=not.in.(rejected,cancelled)");
    BigDecimal out = BigDecimal.ZERO;
    if (paid != null) {
      for (JsonNode row : paid) {
        out = out.add(Rows.money(row, "amount"));
      }
    }
    return released.subtract(out).max(BigDecimal.ZERO);
  }

  public static String destinationContext(String sellerId) {
    return "withdrawal_destination:" + sellerId;
  }

  /** A payout in the field names of the old {@code SellerPayout} type. */
  private Map<String, Object> toPayout(JsonNode row, String sellerId) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("id", Rows.text(row, "id"));
    out.put("seller_id", Rows.text(row, "seller_id"));
    out.put("amount", Rows.money(row, "amount"));
    out.put("method", Rows.text(row, "payment_method"));
    out.put("destination", maskDestination(readDestination(row, sellerId)));
    out.put("status", payoutStatus(Rows.text(row, "status")));
    out.put("created_at", Rows.text(row, "created_at"));
    return out;
  }

  private String readDestination(JsonNode row, String sellerId) {
    String stored = Rows.text(row, "account_reference");
    if (stored == null || !KeyEncryptionService.isEncrypted(stored)) {
      return stored == null ? "" : stored;
    }
    try {
      return crypto.decrypt(stored, destinationContext(sellerId));
    } catch (SellerException e) {
      return "";
    }
  }

  /** {@code jane@example.com} becomes {@code ja•••@example.com}; account numbers keep last 4. */
  public static String maskDestination(String value) {
    if (value == null || value.isBlank()) return "••••";
    int at = value.indexOf('@');
    if (at > 0) {
      return value.substring(0, Math.min(2, at)) + "•••" + value.substring(at);
    }
    String compact = value.replaceAll("\\s+", "");
    return compact.length() > 4 ? "•••• " + compact.substring(compact.length() - 4) : "••••";
  }

  /** Database withdrawal statuses mapped onto the four the payouts page knows. */
  static String payoutStatus(String status) {
    if (status == null) return "pending";
    return switch (status) {
      case "paid" -> "completed";
      case "approved", "processing" -> "processing";
      case "rejected", "cancelled" -> "failed";
      default -> "pending";
    };
  }
}
