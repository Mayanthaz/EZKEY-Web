package com.ezkey.admin;

import static com.ezkey.admin.AdminDataClient.enc;

import com.ezkey.didit.DiditService;
import com.ezkey.seller.auth.SellerAuthService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Admin panel data API. Every route here is behind {@link AdminAuthInterceptor}. Query parameters
 * are whitelisted / sanitised before being placed into PostgREST filters.
 */
@RestController
@RequestMapping("/api/admin")
public class AdminApiController {

  static final Pattern UUID =
      Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");

  private static final Set<String> ROLES = Set.of("buyer", "seller", "admin");
  private static final Set<String> LISTING_STATUSES =
      Set.of("draft", "active", "paused", "sold_out", "removed");
  private static final Set<String> ORDER_STATUSES =
      Set.of("pending", "paid", "processing", "delivered", "completed", "cancelled", "refunded", "disputed");
  private static final Set<String> DISPUTE_STATUSES =
      Set.of("open", "under_review", "resolved_buyer", "resolved_seller", "closed");
  private static final Set<String> VERIFICATION_STATUSES =
      Set.of("pending", "submitted", "verified", "rejected");
  private static final Set<String> REVENUE_ORDER_STATUSES =
      Set.of("paid", "processing", "delivered", "completed");
  private static final Pattern SAFE_SEARCH = Pattern.compile("[^\\p{L}\\p{N} _.@-]");

  /** Marks verifications created by the removed self-approval route (no real Didit check). */
  static final String SELF_APPROVED_WORKFLOW = "inbuilt_biometric_kyc";

  private final AdminDataClient data;
  private final AdminAuditService audit;
  private final SellerAuthService sellerAuth;
  private final DiditService didit;

  public AdminApiController(
      AdminDataClient data, AdminAuditService audit, SellerAuthService sellerAuth, DiditService didit) {
    this.data = data;
    this.audit = audit;
    this.sellerAuth = sellerAuth;
    this.didit = didit;
  }

  // ================================================================ dashboard

  @GetMapping("/stats")
  public Map<String, Object> stats() {
    Instant now = Instant.now();
    String weekAgo = now.minus(7, ChronoUnit.DAYS).toString();
    String revenueStatuses = "status=in.(" + String.join(",", REVENUE_ORDER_STATUSES) + ")";

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("totalUsers", data.count("profiles", ""));
    out.put("buyers", data.count("profiles", "role=eq.buyer"));
    out.put("sellers", data.count("profiles", "role=eq.seller"));
    out.put("admins", data.count("profiles", "role=eq.admin"));
    out.put("newUsers7d", data.count("profiles", "created_at=gte." + enc(weekAgo)));
    out.put("totalListings", data.count("listings", ""));
    out.put("activeListings", data.count("listings", "status=eq.active"));
    out.put("totalOrders", data.count("orders", ""));
    out.put("pendingVerifications",
        data.count("seller_verifications", "application_status=in.(pending,submitted)"));
    out.put("openDisputes", data.count("disputes", "status=in.(open,under_review)"));

    // Revenue and the 14-day chart are computed from a capped fetch (PostgREST aggregates are
    // disabled on most Supabase projects). Flag the cap so the UI can say so.
    final int cap = 10000;
    JsonNode paid =
        data.rows("orders", "select=total_price,platform_fee,created_at&" + revenueStatuses
            + "&order=created_at.desc&limit=" + cap);
    double gross = 0;
    double fees = 0;
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    Map<LocalDate, double[]> byDay = new TreeMap<>();
    for (int i = 13; i >= 0; i--) {
      byDay.put(today.minusDays(i), new double[] {0, 0});
    }
    for (JsonNode row : paid) {
      double total = row.path("total_price").asDouble(0);
      gross += total;
      fees += row.path("platform_fee").asDouble(0);
      try {
        LocalDate day = Instant.parse(row.path("created_at").asText()).atZone(ZoneOffset.UTC).toLocalDate();
        double[] bucket = byDay.get(day);
        if (bucket != null) {
          bucket[0] += 1;
          bucket[1] += total;
        }
      } catch (Exception ignored) {
        // skip rows with unparseable timestamps
      }
    }
    out.put("grossRevenue", round(gross));
    out.put("platformFees", round(fees));
    out.put("revenueCapped", paid.size() >= cap);
    out.put("ordersByDay",
        byDay.entrySet().stream()
            .map(e -> Map.of("date", e.getKey().toString(), "orders", (long) e.getValue()[0],
                "revenue", round(e.getValue()[1])))
            .toList());

    out.put("recentOrders",
        data.rows("orders",
            "select=id,order_number,total_price,status,created_at,"
                + "buyer:profiles!orders_buyer_id_fkey(username),listing:listings(title)"
                + "&order=created_at.desc&limit=6"));
    return out;
  }

  // ================================================================ users

  @GetMapping("/users")
  public Map<String, Object> users(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String role) {
    StringBuilder query = new StringBuilder(
        "select=id,username,display_name,avatar_url,role,balance,is_verified,total_sales,"
            + "total_purchases,rating,created_at&order=created_at.desc");
    if (role != null && !role.isBlank()) {
      query.append("&role=eq.").append(requireIn(role, ROLES, "role"));
    }
    appendSearch(query, q, "username", "display_name");
    Map<String, Object> out = paged("profiles", query.toString(), page, pageSize);

    // Emails live in Supabase Auth, not profiles: attach them to this page's rows.
    JsonNode rows = (JsonNode) out.get("rows");
    List<String> ids = new ArrayList<>();
    rows.forEach(r -> ids.add(r.path("id").asText()));
    Map<String, String> emails = data.emailsFor(ids);
    rows.forEach(r -> {
      if (r instanceof ObjectNode row) {
        String email = emails.get(row.path("id").asText());
        if (email != null) {
          row.put("email", email);
        } else {
          row.putNull("email");
        }
      }
    });
    return out;
  }

  @PatchMapping("/users/{id}")
  public Map<String, Object> updateUser(
      @PathVariable String id,
      @RequestBody Map<String, Object> body,
      HttpServletRequest request) {
    AdminUser admin = admin(request);
    requireUuid(id);
    Map<String, Object> patch = new LinkedHashMap<>();

    if (body.containsKey("role")) {
      String role = requireIn(str(body.get("role")), ROLES, "role");
      if (id.equalsIgnoreCase(admin.id())) {
        throw new AdminException(400, "BAD_REQUEST", "You cannot change your own role.");
      }
      patch.put("role", role);
    }
    if (body.containsKey("is_verified")) {
      if (!(body.get("is_verified") instanceof Boolean verified)) {
        throw new AdminException(400, "BAD_REQUEST", "is_verified must be a boolean.");
      }
      patch.put("is_verified", verified);
    }
    if (patch.isEmpty()) {
      throw new AdminException(400, "BAD_REQUEST", "Nothing to update.");
    }

    JsonNode updated = data.patch("profiles", "id=eq." + id, patch);
    if (updated.isEmpty()) {
      throw new AdminException(404, "NOT_FOUND", "User not found.");
    }
    audit.record(admin, "user.update", "profile", id, new LinkedHashMap<>(patch), AdminAuthController.clientIp(request));
    return Map.of("user", updated.get(0));
  }

  // ================================================================ seller verifications

  @GetMapping("/verifications")
  public Map<String, Object> verifications(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String status) {
    StringBuilder query = new StringBuilder(
        "select=id,user_id,status,application_status,didit_session_id,verification_url,submitted_details,"
            + "created_at,approved_at,rejected_at,user:profiles!seller_verifications_user_id_fkey(username,display_name,role)"
            + "&order=created_at.desc");
    if (status != null && !status.isBlank()) {
      query.append("&application_status=eq.").append(requireIn(status, VERIFICATION_STATUSES, "status"));
    }
    return paged("seller_verifications", query.toString(), page, pageSize);
  }

  @PostMapping("/verifications/{id}/decision")
  public Map<String, Object> decideVerification(
      @PathVariable String id,
      @RequestBody Map<String, Object> body,
      HttpServletRequest request) {
    AdminUser admin = admin(request);
    requireUuid(id);
    String decision = requireIn(str(body.get("decision")), Set.of("approve", "reject"), "decision");
    boolean approve = decision.equals("approve");
    // Set when the admin has reviewed Didit's flags and wants an "In Review" session settled in
    // Didit as part of this decision (the API form of approving/declining it in Didit's console).
    boolean settleInDidit = Boolean.TRUE.equals(body.get("settleInDidit"));

    JsonNode existing = loadVerification(id);
    String userId = existing.get(0).path("user_id").asText();
    requireUuid(userId);

    if (settleInDidit && hasRealDiditSession(existing.get(0))) {
      String sessionId = existing.get(0).path("didit_session_id").asText();
      String current = syncFromDidit(id, existing.get(0)).status();
      if (DIDIT_IN_REVIEW.equals(current)) {
        String who = admin.email() != null ? admin.email() : admin.id();
        try {
          didit.updateStatus(sessionId, approve ? "Approved" : "Declined",
              (approve ? "Approved" : "Declined") + " by EZKEY admin " + who + " after manual review.");
        } catch (DiditService.DiditException e) {
          throw new AdminException(502, "DIDIT_UPDATE_FAILED",
              "Didit did not accept the status change. Try again, or settle it in the Didit console.");
        }
        audit.record(admin, "verification.didit_" + (approve ? "approved" : "declined"),
            "seller_verification", id, Map.of("user_id", userId, "didit_session_id", sessionId),
            AdminAuthController.clientIp(request));
        syncFromDidit(id, existing.get(0));
      }
      existing = loadVerification(id);
    }

    // Two-stage verification: an admin can only approve after Didit's identity check passed.
    if (approve && !passedDiditCheck(existing.get(0))) {
      throw new AdminException(409, "DIDIT_NOT_APPROVED",
          "Didit has not approved this identity check yet. Approve only after the provider status is Approved.");
    }

    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("application_status", approve ? "verified" : "rejected");
    patch.put(approve ? "approved_at" : "rejected_at", Instant.now().toString());
    data.patch("seller_verifications", "id=eq." + id, patch);

    if (approve) {
      // Promote buyers to sellers, but never downgrade an admin.
      JsonNode profile = data.rows("profiles", "select=role&id=eq." + userId + "&limit=1");
      String currentRole = profile.isEmpty() ? "buyer" : profile.get(0).path("role").asText("buyer");
      Map<String, Object> profilePatch = new LinkedHashMap<>();
      profilePatch.put("is_verified", true);
      if (!"admin".equals(currentRole)) {
        profilePatch.put("role", "seller");
      }
      data.patch("profiles", "id=eq." + userId, profilePatch);
    } else {
      data.patch("profiles", "id=eq." + userId, Map.of("is_verified", false));
    }
    data.patch("vendor_details", "user_id=eq." + userId,
        Map.of("id_verification_status", patch.get("application_status")));
    // Apply the decision to the seller API now instead of after its 30-second cache.
    sellerAuth.evictUser(userId);

    audit.record(admin, "verification." + decision, "seller_verification", id,
        Map.of("user_id", userId), AdminAuthController.clientIp(request));
    return Map.of("ok", true, "application_status", patch.get("application_status"));
  }

  /**
   * Pulls the session's latest decision from Didit into seller_verifications. Didit's webhook
   * does this in production; this lets an admin refresh a row when the webhook cannot reach the
   * server (local development) or was missed. Returns Didit's flags so the admin can see why a
   * session went to "In Review".
   */
  @PostMapping("/verifications/{id}/refresh")
  public Map<String, Object> refreshVerification(@PathVariable String id, HttpServletRequest request) {
    admin(request);
    requireUuid(id);
    JsonNode row = loadVerification(id).get(0);
    if (!hasRealDiditSession(row)) {
      throw new AdminException(409, "NO_DIDIT_SESSION", "This application has no Didit session to refresh.");
    }
    DiditSync sync = syncFromDidit(id, row);
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("status", sync.status());
    out.put("application_status", sync.applicationStatus());
    out.put("warnings", sync.warnings());
    return out;
  }

  static final String DIDIT_IN_REVIEW = "In Review";

  record DiditSync(String status, String applicationStatus, List<String> warnings) {}

  private JsonNode loadVerification(String id) {
    JsonNode rows =
        data.rows("seller_verifications",
            "select=id,user_id,application_status,status,workflow_id,didit_session_id&id=eq." + id
                + "&limit=1");
    if (rows.isEmpty()) {
      throw new AdminException(404, "NOT_FOUND", "Verification not found.");
    }
    return rows;
  }

  /** Records made by tests or the removed self-approval route have no session in Didit. */
  static boolean hasRealDiditSession(JsonNode verification) {
    String sessionId = verification.path("didit_session_id").asText("");
    return UUID.matcher(sessionId).matches()
        && !SELF_APPROVED_WORKFLOW.equals(verification.path("workflow_id").asText(""));
  }

  private DiditSync syncFromDidit(String id, JsonNode row) {
    String sessionId = row.path("didit_session_id").asText();
    com.ezkey.didit.DiditModels.Fetched<com.ezkey.didit.DiditModels.DecisionResponse> fetched;
    try {
      fetched = didit.retrieveDecision(sessionId);
    } catch (RuntimeException e) {
      throw new AdminException(502, "DIDIT_UNAVAILABLE", "Could not load this session from Didit. Try again in a moment.");
    }
    String status = fetched.data().status() != null ? fetched.data().status() : row.path("status").asText(null);
    String applicationStatus = row.path("application_status").asText("pending");

    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("status", status);
    patch.put("raw_decision", fetched.raw());
    // Only an open application follows Didit; an admin's verified/rejected decision stands.
    if ("pending".equals(applicationStatus) || "submitted".equals(applicationStatus)) {
      applicationStatus = DiditService.mapDiditStatusToVerificationStatus(status);
      patch.put("application_status", applicationStatus);
      if ("rejected".equals(applicationStatus)) patch.put("rejected_at", Instant.now().toString());
    }
    data.patch("seller_verifications", "id=eq." + id, patch);
    return new DiditSync(status, applicationStatus, diditWarnings(fetched.raw()));
  }

  /** The distinct warning codes Didit attached to any check (ID, liveness, face match, ...). */
  static List<String> diditWarnings(JsonNode decision) {
    List<String> out = new ArrayList<>();
    if (decision == null) return out;
    decision.fields().forEachRemaining(field -> {
      JsonNode value = field.getValue();
      if (value.isObject()) addWarnings(value, out);
      else if (value.isArray()) value.forEach(check -> addWarnings(check, out));
    });
    return out;
  }

  private static void addWarnings(JsonNode check, List<String> out) {
    for (JsonNode warning : check.path("warnings")) {
      String code = warning.path("risk").asText("");
      if (!code.isBlank() && !out.contains(code)) out.add(code);
    }
  }

  /**
   * True only for a real Didit approval: provider status {@code Approved}, and not a record made by
   * the removed self-approval route (which wrote "Approved" without any Didit check).
   */
  static boolean passedDiditCheck(JsonNode verification) {
    String sessionId = verification.path("didit_session_id").asText("");
    return DiditService.isDiditApproved(verification.path("status").asText(null))
        && !SELF_APPROVED_WORKFLOW.equals(verification.path("workflow_id").asText(""))
        && !sessionId.startsWith("inbuilt_");
  }

  // ================================================================ listings

  @GetMapping("/listings")
  public Map<String, Object> listings(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String status) {
    StringBuilder query = new StringBuilder(
        "select=id,title,slug,price,currency,status,featured,stock_count,sold_count,view_count,"
            + "created_at,seller:profiles!listings_seller_id_fkey(username),category:categories(name)"
            + "&order=created_at.desc");
    if (status != null && !status.isBlank()) {
      query.append("&status=eq.").append(requireIn(status, LISTING_STATUSES, "status"));
    }
    appendSearch(query, q, "title");
    return paged("listings", query.toString(), page, pageSize);
  }

  @PatchMapping("/listings/{id}")
  public Map<String, Object> updateListing(
      @PathVariable String id,
      @RequestBody Map<String, Object> body,
      HttpServletRequest request) {
    AdminUser admin = admin(request);
    requireUuid(id);
    Map<String, Object> patch = new LinkedHashMap<>();
    if (body.containsKey("status")) {
      patch.put("status", requireIn(str(body.get("status")), LISTING_STATUSES, "status"));
    }
    if (body.containsKey("featured")) {
      if (!(body.get("featured") instanceof Boolean featured)) {
        throw new AdminException(400, "BAD_REQUEST", "featured must be a boolean.");
      }
      patch.put("featured", featured);
    }
    if (patch.isEmpty()) {
      throw new AdminException(400, "BAD_REQUEST", "Nothing to update.");
    }
    JsonNode updated = data.patch("listings", "id=eq." + id, patch);
    if (updated.isEmpty()) {
      throw new AdminException(404, "NOT_FOUND", "Listing not found.");
    }
    audit.record(admin, "listing.update", "listing", id, new LinkedHashMap<>(patch), AdminAuthController.clientIp(request));
    return Map.of("ok", true);
  }

  // ================================================================ orders (read-only)

  @GetMapping("/orders")
  public Map<String, Object> orders(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String status) {
    StringBuilder query = new StringBuilder(
        "select=id,order_number,quantity,total_price,platform_fee,status,created_at,"
            + "buyer:profiles!orders_buyer_id_fkey(username),"
            + "seller:profiles!orders_seller_id_fkey(username),listing:listings(title)"
            + "&order=created_at.desc");
    if (status != null && !status.isBlank()) {
      query.append("&status=eq.").append(requireIn(status, ORDER_STATUSES, "status"));
    }
    appendSearch(query, q, "order_number");
    return paged("orders", query.toString(), page, pageSize);
  }

  // ================================================================ disputes

  @GetMapping("/disputes")
  public Map<String, Object> disputes(
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize,
      @RequestParam(required = false) String status) {
    StringBuilder query = new StringBuilder(
        "select=id,order_id,reason,description,status,resolution,created_at,resolved_at,"
            + "initiator:profiles!disputes_initiated_by_fkey(username),"
            + "against:profiles!disputes_against_user_fkey(username),"
            + "order:orders(order_number,total_price)&order=created_at.desc");
    if (status != null && !status.isBlank()) {
      query.append("&status=eq.").append(requireIn(status, DISPUTE_STATUSES, "status"));
    }
    return paged("disputes", query.toString(), page, pageSize);
  }

  @PatchMapping("/disputes/{id}")
  public Map<String, Object> updateDispute(
      @PathVariable String id,
      @RequestBody Map<String, Object> body,
      HttpServletRequest request) {
    AdminUser admin = admin(request);
    requireUuid(id);
    String status = requireIn(str(body.get("status")), DISPUTE_STATUSES, "status");
    String resolution = body.get("resolution") == null ? null : str(body.get("resolution")).trim();
    if (resolution != null && resolution.length() > 2000) {
      throw new AdminException(400, "BAD_REQUEST", "Resolution note is too long (max 2000 characters).");
    }

    Map<String, Object> patch = new LinkedHashMap<>();
    patch.put("status", status);
    if (resolution != null && !resolution.isEmpty()) {
      patch.put("resolution", resolution);
    }
    boolean closing = status.startsWith("resolved_") || status.equals("closed");
    patch.put("resolved_by", closing ? admin.id() : null);
    patch.put("resolved_at", closing ? Instant.now().toString() : null);

    JsonNode updated = data.patch("disputes", "id=eq." + id, patch);
    if (updated.isEmpty()) {
      throw new AdminException(404, "NOT_FOUND", "Dispute not found.");
    }
    // Resolving a dispute here records the decision only; it does not move escrow funds.
    audit.record(admin, "dispute.update", "dispute", id,
        Map.of("status", status, "has_resolution", resolution != null && !resolution.isEmpty()),
        AdminAuthController.clientIp(request));
    return Map.of("ok", true);
  }

  // ================================================================ audit log

  @GetMapping("/audit-log")
  public Map<String, Object> auditLog(
      @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "25") int pageSize) {
    return paged(
        "admin_audit_log",
        "select=id,action,target_type,target_id,details,ip_address,created_at,"
            + "admin:profiles(username)&order=created_at.desc",
        page,
        pageSize);
  }

  // ================================================================ helpers

  private Map<String, Object> paged(String table, String query, int page, int pageSize) {
    int safePage = Math.max(1, Math.min(page, 100000));
    int safeSize = Math.max(1, Math.min(pageSize, 100));
    AdminDataClient.Page result = data.page(table, query, (safePage - 1) * safeSize, safeSize);
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("rows", result.rows());
    out.put("total", result.total());
    out.put("page", safePage);
    out.put("pageSize", safeSize);
    return out;
  }

  /** Adds a case-insensitive "contains" match over the given columns, after sanitising the term. */
  private static void appendSearch(StringBuilder query, String q, String... columns) {
    if (q == null) {
      return;
    }
    String term = SAFE_SEARCH.matcher(q.trim()).replaceAll("");
    if (term.length() > 60) {
      term = term.substring(0, 60);
    }
    if (term.isBlank()) {
      return;
    }
    String pattern = "*" + term + "*";
    if (columns.length == 1) {
      query.append("&").append(columns[0]).append("=ilike.").append(enc(pattern));
    } else {
      StringBuilder or = new StringBuilder("(");
      for (int i = 0; i < columns.length; i++) {
        if (i > 0) {
          or.append(",");
        }
        or.append(columns[i]).append(".ilike.").append(pattern);
      }
      or.append(")");
      query.append("&or=").append(enc(or.toString()));
    }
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

  private static String requireIn(String value, Set<String> allowed, String field) {
    if (value == null || !allowed.contains(value)) {
      throw new AdminException(400, "BAD_REQUEST", "Invalid " + field + ".");
    }
    return value;
  }

  private static String str(Object value) {
    return value instanceof String s ? s : null;
  }

  private static double round(double value) {
    return Math.round(value * 100.0) / 100.0;
  }
}
