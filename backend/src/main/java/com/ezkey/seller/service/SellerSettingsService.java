package com.ezkey.seller.service;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.dto.SellerSettingsRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.KeyEncryptionService;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Port of {@code getSellerSettings} / {@code updateSellerSettings}, backed by
 * {@code vendor_details} (store name, e-mail, payout method, PayPal, bank details) and
 * {@code profiles.bio}.
 *
 * <p>Bank details are stored encrypted in {@code vendor_details.bank_info} as
 * {@code {"account": "v1:..."}} and returned masked ({@code •••• 4821}). When the settings form
 * sends the masked value back unchanged, the stored details are kept.
 */
@Service
public class SellerSettingsService {

  static final String MASK_PREFIX = "••••";

  private final SellerDataClient data;
  private final KeyEncryptionService crypto;

  public SellerSettingsService(SellerDataClient data, KeyEncryptionService crypto) {
    this.data = data;
    this.crypto = crypto;
  }

  public Map<String, Object> get(SellerUser seller) {
    JsonNode vendor =
        data.firstRow("vendor_details",
            "select=business_name,business_email,payout_method,paypal_email,bank_info"
                + "&user_id=eq." + seller.id());
    JsonNode profile = data.firstRow("profiles", "select=bio&id=eq." + seller.id());

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("business_name", Rows.text(vendor, "business_name", seller.username()));
    out.put("business_email",
        Rows.text(vendor, "business_email", seller.email() == null ? "" : seller.email()));
    out.put("bio", Rows.text(profile, "bio", ""));
    out.put("payout_method", Rows.text(vendor, "payout_method", "bank_transfer"));
    out.put("paypal_email", Rows.text(vendor, "paypal_email", ""));
    out.put("bank_account_info", maskBank(readBank(vendor, seller.id())));
    return out;
  }

  public Map<String, Object> update(SellerUser seller, SellerSettingsRequest input) {
    String bank = input.bankAccountInfo();
    boolean keepBank = bank != null && bank.startsWith(MASK_PREFIX);

    Map<String, Object> vendor = new LinkedHashMap<>();
    vendor.put("user_id", seller.id());
    vendor.put("business_name", input.businessName());
    vendor.put("business_email", input.businessEmail());
    vendor.put("payout_method", input.payoutMethod());
    vendor.put("paypal_email",
        input.paypalEmail() == null || input.paypalEmail().isBlank() ? null : input.paypalEmail());
    if (!keepBank) {
      vendor.put("bank_info", bank == null || bank.isBlank()
          ? null
          : Map.of("account", crypto.encrypt(bank, bankContext(seller.id()))));
    }

    JsonNode existing = data.firstRow("vendor_details", "select=id&user_id=eq." + seller.id());
    if (existing == null) {
      data.insert("vendor_details", vendor);
    } else {
      data.patch("vendor_details", "user_id=eq." + seller.id(), vendor);
    }
    data.patch("profiles", "id=eq." + seller.id(),
        Map.of("bio", input.bio() == null ? "" : input.bio()));
    return get(seller);
  }

  /** The seller's saved bank details (decrypted), or "" when none are saved. */
  public String savedBankDetails(String sellerId) {
    JsonNode vendor = data.firstRow("vendor_details",
        "select=bank_info&user_id=eq." + SellerDataClient.uuid(sellerId));
    return readBank(vendor, sellerId);
  }

  private String readBank(JsonNode vendor, String sellerId) {
    JsonNode bankInfo = vendor == null ? null : vendor.get("bank_info");
    if (bankInfo == null || bankInfo.isNull()) return "";
    String stored = bankInfo.isObject() ? Rows.text(bankInfo, "account") : bankInfo.asText();
    if (stored == null) return "";
    if (!KeyEncryptionService.isEncrypted(stored)) return stored;
    try {
      return crypto.decrypt(stored, bankContext(sellerId));
    } catch (SellerException e) {
      return "";
    }
  }

  static String bankContext(String sellerId) {
    return "vendor_bank_info:" + sellerId;
  }

  /** {@code Chase Bank 1234 4821} becomes {@code •••• 4821}; empty stays empty. */
  static String maskBank(String value) {
    if (value == null || value.isBlank()) return "";
    String compact = value.replaceAll("\\s+", "");
    return compact.length() > 4
        ? MASK_PREFIX + " " + compact.substring(compact.length() - 4)
        : MASK_PREFIX;
  }
}
