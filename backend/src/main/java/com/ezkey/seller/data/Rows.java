package com.ezkey.seller.data;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/** Null-safe readers for PostgREST rows. */
public final class Rows {

  private Rows() {}

  public static String text(JsonNode row, String field) {
    if (row == null) return null;
    JsonNode v = row.get(field);
    return v == null || v.isNull() ? null : v.asText();
  }

  public static String text(JsonNode row, String field, String fallback) {
    String v = text(row, field);
    return v == null ? fallback : v;
  }

  /** Money/decimal column; {@code 0} when missing. */
  public static BigDecimal money(JsonNode row, String field) {
    if (row == null) return BigDecimal.ZERO;
    JsonNode v = row.get(field);
    if (v == null || v.isNull()) return BigDecimal.ZERO;
    try {
      return v.isNumber() ? v.decimalValue() : new BigDecimal(v.asText());
    } catch (NumberFormatException e) {
      return BigDecimal.ZERO;
    }
  }

  /** Nullable decimal column. */
  public static BigDecimal moneyOrNull(JsonNode row, String field) {
    if (row == null) return null;
    JsonNode v = row.get(field);
    return v == null || v.isNull() ? null : money(row, field);
  }

  public static int integer(JsonNode row, String field) {
    if (row == null) return 0;
    JsonNode v = row.get(field);
    return v == null || v.isNull() ? 0 : v.asInt();
  }

  public static boolean bool(JsonNode row, String field) {
    return row != null && row.path(field).asBoolean(false);
  }

  public static List<String> strings(JsonNode row, String field) {
    List<String> out = new ArrayList<>();
    if (row == null) return out;
    JsonNode v = row.get(field);
    if (v != null && v.isArray()) {
      v.forEach(item -> out.add(item.asText()));
    }
    return out;
  }

  /** An embedded relation: PostgREST returns an object, or an array for to-many. */
  public static JsonNode embedded(JsonNode row, String field) {
    if (row == null) return null;
    JsonNode v = row.get(field);
    if (v == null || v.isNull()) return null;
    if (v.isArray()) return v.isEmpty() ? null : v.get(0);
    return v;
  }

  /** Two decimal places, like {@code Number(x.toFixed(2))}. */
  public static BigDecimal cents(BigDecimal value) {
    return value.setScale(2, RoundingMode.HALF_UP);
  }
}
