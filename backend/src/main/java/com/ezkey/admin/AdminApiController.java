package com.ezkey.admin;

import com.ezkey.didit.DiditModels;
import com.ezkey.didit.DiditService;
import com.ezkey.seller.auth.SellerAuthService;
import com.ezkey.seller.security.KeyEncryptionService;
import com.ezkey.seller.service.SellerFinanceService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Admin panel API. Every route is behind {@link AdminAuthInterceptor} and maps to one admin
 * workflow function in the database (migration 009), called as the signed-in admin. Those
 * functions own the rules: who may act (admin role), which state changes are allowed, the money
 * movements, the notifications and the audit entry, all in one transaction. This controller only
 * checks request shape and does what the database cannot: decrypting payout destinations and
 * clearing the seller API's access cache.
 */
@RestController
@RequestMapping("/api/admin")
public class AdminApiController {

  static final Pattern UUID =
      Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");

  private final AdminRpcClient rpc;
  private final SellerAuthService sellerAuth;
  private final KeyEncryptionService crypto;
  private final DiditService didit;

  public AdminApiController(
      AdminRpcClient rpc, SellerAuthService sellerAuth, KeyEncryptionService crypto,
      DiditService didit) {
    this.rpc = rpc;
    this.sellerAuth = sellerAuth;
    this.crypto = crypto;
    this.didit = didit;
  }

  // ================================================================ dashboard

  @GetMapping("/stats")
  public JsonNode stats(HttpServletRequest request) {
    return call(request, "admin_dashboard", args());
  }

  // ================================================================ buyers & sellers

  @GetMapping("/users")
  public JsonNode users(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String role,
      @RequestParam(required = false) String status,
      HttpServletRequest request) {
    return call(request, "admin_list_users",
        args("p_q", q, "p_role", role, "p_status", status, "p_page", page, "p_page_size", pageSize));
  }

  /** Role (buyer/seller) and the verified badge. */
  @PatchMapping("/users/{id}")
  public JsonNode updateUser(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    JsonNode result = call(request, "admin_update_user",
        args("p_user_id", id, "p_role", str(body, "role"), "p_is_verified", bool(body, "is_verified")));
    sellerAuth.evictUser(id);
    return result;
  }

  /** Suspend, ban or reactivate an account (and pause/remove its listings). */
  @PostMapping("/users/{id}/status")
  public JsonNode setUserStatus(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    JsonNode result = call(request, "admin_set_user_status",
        args("p_user_id", id, "p_status", str(body, "status"), "p_reason", str(body, "reason")));
    sellerAuth.evictUser(id);
    return result;
  }

  // ================================================================ seller verification (KYC)

  @GetMapping("/verifications")
  public JsonNode verifications(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String status,
      HttpServletRequest request) {
    return call(request, "admin_list_verifications",
        args("p_status", status, "p_page", page, "p_page_size", pageSize));
  }

  @PostMapping("/verifications/{id}/decision")
  public JsonNode decideVerification(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    String decision = str(body, "decision");
    // settleInDidit: the admin reviewed what Didit flagged on an "In Review" session and wants it
    // approved or declined in Didit as part of this decision (no trip to the Didit console).
    if (Boolean.TRUE.equals(bool(body, "settleInDidit"))
        && ("approve".equals(decision) || "reject".equals(decision))) {
      settleInDidit(id, "approve".equals(decision), str(body, "reason"), request);
    }
    JsonNode result = call(request, "admin_review_verification",
        args("p_id", id, "p_decision", str(body, "decision"),
            "p_reason", str(body, "reason"), "p_notes", str(body, "notes")));
    // Apply the decision to the seller API now instead of after its 30-second cache.
    evict(result.path("user_id").asText(null));
    return result;
  }

  /**
   * Pulls the session's latest decision from Didit onto the application. Didit's webhook does this
   * in production; this covers a missed webhook and local development, where Didit cannot reach
   * the server. Returns Didit's warning codes so the admin can see why a session is "In Review".
   */
  @PostMapping("/verifications/{id}/refresh")
  public Map<String, Object> refreshVerification(@PathVariable String id, HttpServletRequest request) {
    requireUuid(id);
    return syncFromDidit(id, diditSessionId(id, request), true, null, request);
  }

  static final String DIDIT_IN_REVIEW = "In Review";

  private void settleInDidit(String id, boolean approve, String reason, HttpServletRequest request) {
    if (!approve && (reason == null || reason.isBlank())) {
      // admin_review_verification needs a reason; check before changing anything in Didit.
      throw new AdminException(400, "BAD_REQUEST", "Rejection reason is required.");
    }
    String sessionId = diditSessionId(id, request);
    Object current = syncFromDidit(id, sessionId, true, null, request).get("status");
    if (!DIDIT_IN_REVIEW.equals(current)) {
      return; // already settled in Didit; the usual decision rules apply
    }
    AdminUser admin = admin(request);
    String who = admin.email() != null ? admin.email() : admin.id();
    String comment = approve
        ? "Approved by EZKEY admin " + who + " after manual review."
        : "Declined by EZKEY admin " + who + ": " + reason.trim();
    try {
      didit.updateStatus(sessionId, approve ? "Approved" : "Declined", comment);
    } catch (RuntimeException e) {
      throw new AdminException(502, "DIDIT_UPDATE_FAILED",
          "Didit did not accept the status change. Try again, or settle it in the Didit console.");
    }
    // A decline must not reject the application here: admin_review_verification does that next,
    // with the reason and the applicant's notification.
    syncFromDidit(id, sessionId, approve,
        approve ? "verification.didit_approved" : "verification.didit_declined", request);
  }

  /** The application's Didit session id; also checks that the admin may review KYC. */
  private String diditSessionId(String id, HttpServletRequest request) {
    JsonNode verification = call(request, "admin_get_verification_session", args("p_id", id));
    String sessionId = verification.path("didit_session_id").asText("");
    if (!hasRealDiditSession(sessionId, verification.path("workflow_id").asText(""))) {
      throw new AdminException(409, "NO_DIDIT_SESSION", "This application has no Didit session.");
    }
    return sessionId;
  }

  private Map<String, Object> syncFromDidit(
      String id, String sessionId, boolean follow, String auditAction, HttpServletRequest request) {
    DiditModels.Fetched<DiditModels.DecisionResponse> fetched;
    try {
      fetched = didit.retrieveDecision(sessionId);
    } catch (RuntimeException e) {
      throw new AdminException(502, "DIDIT_UNAVAILABLE",
          "Could not load this session from Didit. Try again in a moment.");
    }
    String status = fetched.data().status();
    if (status == null || status.isBlank()) {
      throw new AdminException(502, "DIDIT_UNAVAILABLE", "Didit returned no status for this session.");
    }
    JsonNode saved = call(request, "admin_record_didit_status",
        args("p_id", id, "p_status", status, "p_decision", fetched.raw(), "p_follow", follow,
            "p_action", auditAction));
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("status", status);
    out.put("application_status", saved.path("application_status").asText(null));
    out.put("warnings", diditWarnings(fetched.raw()));
    return out;
  }

  /** Test sessions and records from the removed self-approval route have no session in Didit. */
  static boolean hasRealDiditSession(String sessionId, String workflowId) {
    return sessionId != null && UUID.matcher(sessionId).matches()
        && !"inbuilt_biometric_kyc".equals(workflowId);
  }

  /** The distinct warning codes Didit attached to any check (ID, liveness, face match, ...). */
  static List<String> diditWarnings(JsonNode decision) {
    List<String> out = new ArrayList<>();
    if (decision == null) {
      return out;
    }
    decision.fields().forEachRemaining(field -> {
      JsonNode value = field.getValue();
      if (value.isObject()) {
        addWarnings(value, out);
      } else if (value.isArray()) {
        value.forEach(check -> addWarnings(check, out));
      }
    });
    return out;
  }

  private static void addWarnings(JsonNode check, List<String> out) {
    for (JsonNode warning : check.path("warnings")) {
      String code = warning.path("risk").asText("");
      if (!code.isBlank() && !out.contains(code)) {
        out.add(code);
      }
    }
  }

  // ================================================================ withdrawals

  @GetMapping("/withdrawals")
  public JsonNode withdrawals(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String status,
      HttpServletRequest request) {
    JsonNode result = call(request, "admin_list_withdrawals",
        args("p_status", status, "p_page", page, "p_page_size", pageSize));
    // The payout destination is stored encrypted. Only admins who pay out see it in full.
    boolean full = admin(request).can("withdrawals");
    result.path("rows").forEach(row -> {
      if (row instanceof ObjectNode w) {
        String destination = destination(w.path("account_reference").asText(null),
            w.path("seller_id").asText(""));
        w.remove("account_reference");
        w.put("destination", full ? destination : SellerFinanceService.maskDestination(destination));
      }
    });
    return result;
  }

  /** action: approve | mark_paid | reject (reject returns the money to the seller's balance). */
  @PostMapping("/withdrawals/{id}/process")
  public JsonNode processWithdrawal(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    return call(request, "admin_process_withdrawal",
        args("p_id", id, "p_action", str(body, "action"), "p_note", str(body, "note")));
  }

  // ================================================================ disputes

  @GetMapping("/disputes")
  public JsonNode disputes(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String scope,
      HttpServletRequest request) {
    return call(request, "admin_list_disputes",
        args("p_status", status, "p_scope", scope, "p_page", page, "p_page_size", pageSize));
  }

  /**
   * One dispute with both sides' explanations and the chat. Screenshots are private; each comes
   * back with a link that works for 10 minutes.
   */
  @GetMapping("/disputes/{id}")
  public JsonNode dispute(@PathVariable String id, HttpServletRequest request) {
    requireUuid(id);
    JsonNode dispute = call(request, "admin_get_dispute", args("p_id", id));
    if (dispute instanceof ObjectNode node) {
      List<String> files = new ArrayList<>();
      node.path("files").forEach(f -> files.add(f.asText()));
      String token = (String) request.getAttribute(AdminAuthInterceptor.ATTR_TOKEN);
      ObjectNode urls = node.putObject("file_urls");
      rpc.signEvidence(files, token, 600).forEach(urls::put);
    }
    return dispute;
  }

  /** A message from EZKEY Support in the dispute chat; both parties see it. */
  @PostMapping("/disputes/{id}/messages")
  public JsonNode disputeMessage(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    return call(request, "admin_dispute_message", args("p_id", id, "p_body", str(body, "body")));
  }

  /** Assign to yourself (no adminId) or, as super admin, to another admin. */
  @PostMapping("/disputes/{id}/assign")
  public JsonNode assignDispute(
      @PathVariable String id, @RequestBody(required = false) Map<String, Object> body,
      HttpServletRequest request) {
    requireUuid(id);
    String adminId = body == null ? null : str(body, "adminId");
    if (adminId != null) {
      requireUuid(adminId);
    }
    return call(request, "admin_assign_dispute", args("p_id", id, "p_admin_id", adminId));
  }

  /** outcome: refund_buyer | release_seller | dismiss. Moves escrow funds accordingly. */
  @PostMapping("/disputes/{id}/resolve")
  public JsonNode resolveDispute(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    return call(request, "admin_resolve_dispute",
        args("p_id", id, "p_outcome", str(body, "outcome"), "p_resolution", str(body, "resolution")));
  }

  // ================================================================ reports

  @GetMapping("/reports")
  public JsonNode reports(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String status,
      HttpServletRequest request) {
    return call(request, "admin_list_reports",
        args("p_status", status, "p_page", page, "p_page_size", pageSize));
  }

  /** action: start_review | dismiss | remove_listing | suspend_user | ban_user. */
  @PostMapping("/reports/{id}/review")
  public JsonNode reviewReport(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    JsonNode result = call(request, "admin_review_report",
        args("p_id", id, "p_action", str(body, "action"), "p_note", str(body, "note")));
    evict(result.path("reported_user_id").asText(null));
    return result;
  }

  // ================================================================ categories

  @GetMapping("/categories")
  public JsonNode categories(HttpServletRequest request) {
    return call(request, "admin_list_categories", args());
  }

  @PostMapping("/categories")
  public JsonNode createCategory(@RequestBody Map<String, Object> body, HttpServletRequest request) {
    return saveCategory(null, body, request);
  }

  @PutMapping("/categories/{id}")
  public JsonNode updateCategory(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    return saveCategory(id, body, request);
  }

  @DeleteMapping("/categories/{id}")
  public JsonNode deleteCategory(@PathVariable String id, HttpServletRequest request) {
    requireUuid(id);
    return call(request, "admin_delete_category", args("p_id", id));
  }

  private JsonNode saveCategory(String id, Map<String, Object> body, HttpServletRequest request) {
    Object sortOrder = body.get("sort_order");
    if (sortOrder != null && !(sortOrder instanceof Integer)) {
      throw new AdminException(400, "BAD_REQUEST", "sort_order must be a whole number.");
    }
    return call(request, "admin_save_category",
        args("p_id", id, "p_name", str(body, "name"), "p_slug", str(body, "slug"),
            "p_description", str(body, "description"), "p_icon", str(body, "icon"),
            "p_image_url", str(body, "image_url"), "p_sort_order", sortOrder,
            "p_is_active", bool(body, "is_active")));
  }

  // ================================================================ listings & orders

  @GetMapping("/listings")
  public JsonNode listings(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String sellerId,
      HttpServletRequest request) {
    if (sellerId != null && !sellerId.isBlank()) {
      requireUuid(sellerId);
    } else {
      sellerId = null;
    }
    return call(request, "admin_list_listings",
        args("p_q", q, "p_status", status, "p_page", page, "p_page_size", pageSize,
            "p_seller_id", sellerId));
  }

  /** Sellers / shops with listing counts, for the "by seller" view of the listings page. */
  @GetMapping("/listings/sellers")
  public JsonNode listingSellers(
      @RequestParam(required = false) String q, HttpServletRequest request) {
    return call(request, "admin_list_listing_sellers", args("p_q", q));
  }

  @PatchMapping("/listings/{id}")
  public JsonNode moderateListing(
      @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
    requireUuid(id);
    return call(request, "admin_moderate_listing",
        args("p_id", id, "p_status", str(body, "status"), "p_featured", bool(body, "featured"),
            "p_reason", str(body, "reason")));
  }

  @GetMapping("/orders")
  public JsonNode orders(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String status,
      HttpServletRequest request) {
    return call(request, "admin_list_orders",
        args("p_q", q, "p_status", status, "p_page", page, "p_page_size", pageSize));
  }

  // ================================================================ payments

  /** Payment references: order payments and wallet top-ups. kind: order | wallet_top_up | balance_top_up. */
  @GetMapping("/payments")
  public JsonNode payments(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String kind,
      @RequestParam(required = false) String status,
      HttpServletRequest request) {
    return call(request, "admin_list_payments",
        args("p_q", q, "p_kind", kind, "p_status", status, "p_page", page, "p_page_size", pageSize));
  }

  // ================================================================ audit log & admins

  @GetMapping("/audit-log")
  public JsonNode auditLog(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "25") int pageSize,
      HttpServletRequest request) {
    return call(request, "admin_list_audit", args("p_page", page, "p_page_size", pageSize));
  }

  @GetMapping("/admins")
  public JsonNode admins(HttpServletRequest request) {
    return call(request, "admin_list_admins", args());
  }

  /** Adds or updates an admin (super admin only). The person must already have a login. */
  @PostMapping("/admins")
  public JsonNode saveAdmin(@RequestBody Map<String, Object> body, HttpServletRequest request) {
    return call(request, "admin_save_admin",
        args("p_email", str(body, "email"), "p_admin_name", str(body, "admin_name"),
            "p_phone", str(body, "phone"), "p_role", str(body, "role"),
            "p_status", str(body, "status")));
  }

  // ================================================================ helpers

  private JsonNode call(HttpServletRequest request, String function, Map<String, Object> args) {
    String token = (String) request.getAttribute(AdminAuthInterceptor.ATTR_TOKEN);
    return rpc.call(function, args, token, AdminAuthController.clientIp(request));
  }

  private String destination(String stored, String sellerId) {
    if (stored == null || stored.isBlank()) {
      return "";
    }
    if (!KeyEncryptionService.isEncrypted(stored)) {
      return stored;
    }
    try {
      return crypto.decrypt(stored, SellerFinanceService.destinationContext(sellerId));
    } catch (RuntimeException e) {
      return "(could not decrypt)";
    }
  }

  private void evict(String userId) {
    if (userId != null && UUID.matcher(userId).matches()) {
      sellerAuth.evictUser(userId);
    }
  }

  /** Named function arguments; values may be null (sent as SQL NULL). */
  static Map<String, Object> args(Object... pairs) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (int i = 0; i + 1 < pairs.length; i += 2) {
      out.put((String) pairs[i], pairs[i + 1]);
    }
    return out;
  }

  private static AdminUser admin(HttpServletRequest request) {
    AdminUser admin = (AdminUser) request.getAttribute(AdminAuthInterceptor.ATTR_ADMIN);
    if (admin == null) {
      throw new AdminException(401, "UNAUTHORIZED", "Admin authentication required.");
    }
    return admin;
  }

  private static void requireUuid(String value) {
    if (value == null || !UUID.matcher(value).matches()) {
      throw new AdminException(400, "BAD_REQUEST", "Invalid id.");
    }
  }

  private static String str(Map<String, Object> body, String key) {
    Object value = body.get(key);
    if (value == null) {
      return null;
    }
    if (!(value instanceof String s)) {
      throw new AdminException(400, "BAD_REQUEST", key + " must be text.");
    }
    return s;
  }

  private static Boolean bool(Map<String, Object> body, String key) {
    Object value = body.get(key);
    if (value == null) {
      return null;
    }
    if (!(value instanceof Boolean b)) {
      throw new AdminException(400, "BAD_REQUEST", key + " must be true or false.");
    }
    return b;
  }
}
