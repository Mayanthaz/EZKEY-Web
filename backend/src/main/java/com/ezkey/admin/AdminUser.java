package com.ezkey.admin;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

/**
 * A row of {@code public.admins} for the signed-in admin, as returned by {@code admin_me()}.
 * {@code permissions} are the areas the admin's role may change (see {@code admin_permissions}).
 */
public record AdminUser(
    String id,
    String email,
    String adminName,
    String phone,
    String role,
    String status,
    String lastLoginAt,
    List<String> permissions) {

  public boolean can(String area) {
    return permissions != null && permissions.contains(area);
  }

  static AdminUser fromJson(JsonNode node) {
    if (node == null || !node.isObject() || node.path("id").asText("").isBlank()) {
      return null;
    }
    List<String> permissions = new ArrayList<>();
    node.path("permissions").forEach(p -> permissions.add(p.asText()));
    return new AdminUser(
        node.path("id").asText(),
        text(node, "email"),
        text(node, "adminName"),
        text(node, "phone"),
        text(node, "role"),
        text(node, "status"),
        text(node, "lastLoginAt"),
        List.copyOf(permissions));
  }

  private static String text(JsonNode node, String field) {
    JsonNode value = node.path(field);
    return value.isMissingNode() || value.isNull() ? null : value.asText();
  }
}
