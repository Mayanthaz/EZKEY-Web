package com.ezkey.seller;

import com.ezkey.didit.DiditService;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.supabase.SupabaseClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Port of {@code lib/seller-verification.ts}: records a Didit result in {@code seller_verifications}
 * and {@code vendor_details}. Column names are unchanged.
 *
 * <p>Two-stage verification (changed on purpose from the TypeScript):
 *
 * <ul>
 *   <li>A Didit update never gives seller access: it no longer sets {@code profiles.role = seller}
 *       or {@code is_verified}, and a Didit "Approved" is stored as {@code submitted} (waiting for
 *       admin review). Only the admin decision endpoint sets {@code verified} and the seller role.
 *   <li>A Didit update never overwrites an admin decision: once an admin approved or rejected a
 *       verification, later webhooks and status refreshes still record Didit's raw status and
 *       payloads, but leave {@code application_status} as the admin set it.
 *   <li>A Didit session already stored for one user can never be re-assigned to another user.
 * </ul>
 */
@Service
public class SellerVerificationService {

  /** Actions written to {@code admin_audit_log} by the admin decision endpoint. */
  static final String ADMIN_DECISION_ACTIONS = "(verification.approve,verification.reject)";

  private final SupabaseClient supabase;
  private final SellerDataClient data;
  private final ObjectMapper objectMapper;

  public SellerVerificationService(
      SupabaseClient supabase, SellerDataClient data, ObjectMapper objectMapper) {
    this.supabase = supabase;
    this.data = data;
    this.objectMapper = objectMapper;
  }

  public record UpdateInput(
      String userId,
      String sessionId,
      String status,
      Integer sessionNumber,
      String workflowId,
      Integer workflowVersion,
      String vendorData,
      String verificationUrl,
      Object metadata,
      Map<String, Object> submittedDetails,
      Object providerPayload,
      Object webhookPayload,
      Object rawDecision,
      String lastWebhookEventId,
      String lastWebhookAt,
      String businessName,
      String businessEmail,
      String payoutMethod) {}

  public record UpdateResult(String applicationStatus, boolean approved) {}

  public static String statusFromDecision(Object decision, String fallback) {
    if (decision instanceof Map<?, ?> map) {
      Object status = map.get("status");
      if (status instanceof String s) return s;
    }
    // Jackson-decoded payloads may be JsonNode
    try {
      if (decision != null) {
        var node = new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(decision);
        if (node.has("status") && node.get("status").isTextual()) return node.get("status").asText();
      }
    } catch (Exception ignored) {}
    return fallback != null ? fallback : "Not Started";
  }

  public static String verificationUrl(Object payload) {
    if (payload == null) return null;
    try {
      var node = new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(payload);
      if (node.has("url") && node.get("url").isTextual()) return node.get("url").asText();
      if (node.has("session_url") && node.get("session_url").isTextual()) return node.get("session_url").asText();
    } catch (Exception ignored) {}
    if (payload instanceof Map<?, ?> map) {
      Object url = map.get("url");
      if (url instanceof String s) return s;
      Object sessionUrl = map.get("session_url");
      if (sessionUrl instanceof String s) return s;
    }
    return null;
  }

  public UpdateResult applyUpdate(UpdateInput input) {
    String status = input.status() != null ? input.status() : "Not Started";
    String diditApplicationStatus = DiditService.mapDiditStatusToVerificationStatus(status);
    String now = Instant.now().toString();

    // What is stored for this Didit session already (if anything).
    JsonNode current =
        data.firstRow(
            "seller_verifications",
            "select=id,user_id,application_status&didit_session_id=eq."
                + SellerDataClient.enc(input.sessionId()));
    if (current != null) {
      String owner = current.path("user_id").asText(null);
      if (owner != null && !owner.equals(input.userId())) {
        throw new IllegalStateException("Verification session belongs to another user.");
      }
    }
    String locked = adminDecision(current);

    // An admin decision wins over anything Didit reports later.
    String applicationStatus = locked != null ? locked : diditApplicationStatus;
    boolean rejectedByDidit = locked == null && "rejected".equals(diditApplicationStatus);

    Map<String, Object> verificationRecord = new LinkedHashMap<>();
    verificationRecord.put("user_id", input.userId());
    verificationRecord.put("didit_session_id", input.sessionId());
    verificationRecord.put("status", status);
    if (locked == null) {
      verificationRecord.put("application_status", applicationStatus);
    }
    if (input.sessionNumber() != null) verificationRecord.put("session_number", input.sessionNumber());
    if (input.workflowId() != null) verificationRecord.put("workflow_id", input.workflowId());
    if (input.workflowVersion() != null) verificationRecord.put("workflow_version", input.workflowVersion());
    if (input.vendorData() != null) verificationRecord.put("vendor_data", input.vendorData());
    if (input.verificationUrl() != null) verificationRecord.put("verification_url", input.verificationUrl());
    if (input.metadata() != null) verificationRecord.put("metadata", input.metadata());
    if (input.submittedDetails() != null) verificationRecord.put("submitted_details", input.submittedDetails());
    if (input.providerPayload() != null) verificationRecord.put("provider_payload", input.providerPayload());
    if (input.webhookPayload() != null) verificationRecord.put("webhook_payload", input.webhookPayload());
    if (input.rawDecision() != null) verificationRecord.put("raw_decision", input.rawDecision());
    if (input.lastWebhookEventId() != null) verificationRecord.put("last_webhook_event_id", input.lastWebhookEventId());
    if (input.lastWebhookAt() != null) verificationRecord.put("last_webhook_at", input.lastWebhookAt());
    if (rejectedByDidit) {
      verificationRecord.put("rejected_at", now);
    }

    supabase.upsert("seller_verifications", verificationRecord, "didit_session_id");

    Map<String, Object> vendorDetails = new LinkedHashMap<>();
    vendorDetails.put("user_id", input.userId());
    if (locked == null) {
      vendorDetails.put("id_verification_status", applicationStatus);
    }
    if (input.businessName() != null) vendorDetails.put("business_name", input.businessName());
    if (input.businessEmail() != null) vendorDetails.put("business_email", input.businessEmail());
    if (input.payoutMethod() != null) vendorDetails.put("payout_method", input.payoutMethod());
    if (vendorDetails.size() > 1) {
      supabase.upsert("vendor_details", vendorDetails, "user_id");
    }

    // No profile change here: seller access is granted only by an admin approval.
    return new UpdateResult(applicationStatus, "verified".equals(applicationStatus));
  }

  /**
   * The admin's decision for this stored verification, or {@code null} if Didit may still change
   * it. {@code verified} can only come from an admin; a {@code rejected} counts as an admin decision
   * only if the admin audit log has one for this verification (Didit can also reject).
   */
  private String adminDecision(JsonNode current) {
    if (current == null) {
      return null;
    }
    String stored = current.path("application_status").asText("");
    if ("verified".equals(stored)) {
      return "verified";
    }
    if ("rejected".equals(stored)) {
      String id = current.path("id").asText(null);
      if (id != null && SellerDataClient.isUuid(id)) {
        JsonNode decision =
            data.firstRow(
                "admin_audit_log",
                "select=id&target_type=eq.seller_verification&target_id=eq." + id
                    + "&action=in." + ADMIN_DECISION_ACTIONS);
        if (decision != null) {
          return "rejected";
        }
      }
    }
    return null;
  }
}
