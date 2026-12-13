package com.ezkey.payment;

import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Remembers the billing details a buyer last paid with (table {@code buyer_billing_details},
 * migration 020), so checkout and Add funds can pre-fill them next time. Saving never fails a
 * payment: if the table is missing or the write fails, it is only logged.
 */
@Component
public class BillingDetailsStore {

  private static final Logger log = LoggerFactory.getLogger(BillingDetailsStore.class);
  static final String TABLE = "buyer_billing_details";

  private final SellerDataClient data;

  public BillingDetailsStore(SellerDataClient data) {
    this.data = data;
  }

  public void save(
      String userId, String firstName, String lastName, String phone, String address, String city,
      String country) {
    Map<String, Object> row = new LinkedHashMap<>();
    row.put("first_name", firstName.trim());
    row.put("last_name", lastName.trim());
    row.put("phone", phone.replace(" ", ""));
    row.put("address", address.trim());
    row.put("city", city.trim());
    row.put("country", country.trim());
    row.put("updated_at", Instant.now().toString());
    String id = SellerDataClient.uuid(userId);
    try {
      JsonNode updated = data.patch(TABLE, "user_id=eq." + id, row);
      if (updated != null && updated.isArray() && !updated.isEmpty()) {
        return;
      }
      row.put("user_id", id);
      try {
        data.insert(TABLE, row);
      } catch (RuntimeException e) {
        // Two payments started at once: the other one inserted the row first.
        row.remove("user_id");
        data.patch(TABLE, "user_id=eq." + id, row);
      }
    } catch (RuntimeException e) {
      log.warn("Could not save billing details for buyer {}: {}", id, e.getMessage());
    }
  }

  public void save(String userId, CheckoutRequest r) {
    save(userId, r.firstName(), r.lastName(), r.phone(), r.address(), r.city(), r.country());
  }

  public void save(String userId, TopUpRequest r) {
    save(userId, r.firstName(), r.lastName(), r.phone(), r.address(), r.city(), r.country());
  }
}
