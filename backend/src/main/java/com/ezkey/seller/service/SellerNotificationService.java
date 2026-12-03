package com.ezkey.seller.service;

import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Port of {@code getSellerNotifications} / {@code markNotificationRead}, backed by the
 * {@code notifications} table. Only the seller's own notifications are read or changed.
 */
@Service
public class SellerNotificationService {

  private static final int LIMIT = 100;

  private final SellerDataClient data;

  public SellerNotificationService(SellerDataClient data) {
    this.data = data;
  }

  public List<Map<String, Object>> list(String sellerId) {
    JsonNode rows =
        data.rows("notifications",
            "select=id,user_id,title,body,type,link,is_read,created_at&user_id=eq." + sellerId
                + "&order=created_at.desc&limit=" + LIMIT);
    List<Map<String, Object>> out = new ArrayList<>();
    for (JsonNode row : rows) {
      Map<String, Object> item = new LinkedHashMap<>();
      item.put("id", Rows.text(row, "id"));
      item.put("seller_id", Rows.text(row, "user_id"));
      item.put("title", Rows.text(row, "title"));
      item.put("body", Rows.text(row, "body", ""));
      item.put("type", Rows.text(row, "type"));
      item.put("link", Rows.text(row, "link"));
      item.put("is_read", Rows.bool(row, "is_read"));
      item.put("created_at", Rows.text(row, "created_at"));
      out.add(item);
    }
    return out;
  }

  /** Marks one of the seller's notifications read; unknown ids are ignored, like before. */
  public boolean markRead(String sellerId, String notificationId) {
    if (!SellerDataClient.isUuid(notificationId)) {
      return false;
    }
    JsonNode updated =
        data.patch("notifications", "id=eq." + notificationId + "&user_id=eq." + sellerId,
            Map.of("is_read", true));
    return updated.isArray() && !updated.isEmpty();
  }
}
