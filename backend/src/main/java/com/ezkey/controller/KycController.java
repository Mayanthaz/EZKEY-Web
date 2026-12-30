package com.ezkey.controller;

import com.ezkey.config.AppProperties;
import com.ezkey.didit.DiditModels;
import com.ezkey.didit.DiditService;
import com.ezkey.seller.SellerVerificationService;
import com.ezkey.supabase.SupabaseClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Ports:
 * <ul>
 *   <li>{@code app/api/kyc/didit/session/route.ts} (POST)
 *   <li>{@code app/api/kyc/didit/status/route.ts} (GET)
 *   <li>{@code app/api/kyc/didit/approve/route.ts} (POST) - now always refused, see
 *       {@link #selfApprove()}
 * </ul>
 * All validation messages, status codes and Didit error handling are kept 1:1.
 */
@RestController
@RequestMapping("/api/kyc/didit")
public class KycController {

  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(KycController.class);

  /** Upper bounds for application fields; longer values are refused as an invalid payload. */
  private static final int MAX_FIELD_LENGTH = 2000;
  private static final int MAX_LIST_ITEMS = 50;

  private final AppProperties props;
  private final SupabaseClient supabase;
  private final DiditService diditService;
  private final SellerVerificationService sellerVerificationService;
  private final ObjectMapper objectMapper;
  private final com.ezkey.seller.security.SellerRateLimiter rateLimiter;

  public KycController(
      AppProperties props,
      SupabaseClient supabase,
      DiditService diditService,
      SellerVerificationService sellerVerificationService,
      ObjectMapper objectMapper,
      com.ezkey.seller.security.SellerRateLimiter rateLimiter) {
    this.props = props;
    this.supabase = supabase;
    this.diditService = diditService;
    this.sellerVerificationService = sellerVerificationService;
    this.objectMapper = objectMapper;
    this.rateLimiter = rateLimiter;
  }

  // -----------------------------------------------------------------------
  // POST /api/kyc/didit/session — port of app/api/kyc/didit/session/route.ts
  // -----------------------------------------------------------------------
  @PostMapping("/session")
  public ResponseEntity<Map<String, Object>> createSession(
      HttpServletRequest request, @RequestBody(required = false) Map<String, Object> body) {

    if (!props.hasEnvVars()) {
      return error(503, "Authentication is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local.");
    }

    SupabaseClient.SupabaseUser user = resolveUser(request);
    if (user == null) {
      return error(401, "Please log in or create an EZKEY account before starting KYC.");
    }
    // Each session is a paid Didit call: cap how often one account can start them.
    try {
      rateLimiter.check(com.ezkey.seller.security.SellerRateLimiter.Limit.KYC, user.id());
    } catch (RuntimeException e) {
      return error(429, "Too many verification attempts. Please wait an hour and try again.");
    }

    if (body == null) {
      return error(400, "Invalid seller application payload.");
    }

    SellerApplicationPayload payload = parsePayload(body);
    if (payload == null) {
      return error(400, "Invalid seller application payload.");
    }

    String email = notBlank(payload.email()) ? payload.email() : user.email();
    List<String> missing = new ArrayList<>();
    if (isBlank(payload.legalName())) missing.add("legal name");
    if (isBlank(email)) missing.add("email");
    if (isBlank(payload.country())) missing.add("country");
    if (isBlank(payload.dateOfBirth())) missing.add("date of birth");
    if (isBlank(payload.documentType())) missing.add("ID document type");
    if (isBlank(payload.storeName())) missing.add("store name");
    if (isBlank(payload.sellerType())) missing.add("seller type");
    if (isBlank(payload.deliveryPlan())) missing.add("delivery plan");
    if (payload.productCategories().isEmpty()) missing.add("at least one product category");
    if (isBlank(payload.payoutCountry())) missing.add("payout country");
    if (isBlank(payload.accountHolderName())) missing.add("account holder name");

    if (!missing.isEmpty()) {
      return error(400, "Please complete: " + String.join(", ", missing) + ".");
    }
    if (!payload.sellerRulesAccepted() || !payload.kycConsent()) {
      return error(400, "Please accept the seller rules and consent to Didit identity verification before continuing.");
    }
    if (!props.hasAdminClient()) {
      return error(500, "Seller verification storage is not configured. Add SUPABASE_SERVICE_ROLE_KEY.");
    }

    try {
      DiditModels.Fetched<DiditModels.CreateSessionResponse> created = diditService.createSession(new DiditModels.CreateSessionInput(
          user.id(), email, normalizePhone(payload.phone()), payload.legalName(), payload.dateOfBirth(),
          payload.country(), payload.documentType(), payload.storeName(), payload.sellerType(),
          payload.payoutCountry(), getOrigin(request)));
      DiditModels.CreateSessionResponse session = created.data();

      Map<String, Object> submittedDetails = new LinkedHashMap<>();
      submittedDetails.put("legal_name", payload.legalName());
      submittedDetails.put("email", email);
      submittedDetails.put("phone", payload.phone());
      submittedDetails.put("country", payload.country());
      submittedDetails.put("date_of_birth", payload.dateOfBirth());
      submittedDetails.put("document_type", payload.documentType());
      submittedDetails.put("store_name", payload.storeName());
      submittedDetails.put("seller_type", payload.sellerType());
      submittedDetails.put("product_categories", payload.productCategories());
      submittedDetails.put("delivery_plan", payload.deliveryPlan());
      submittedDetails.put("residential_address", payload.residentialAddress());
      submittedDetails.put("business_name", payload.businessName());
      submittedDetails.put("registration_number", payload.registrationNumber());
      submittedDetails.put("payout_method", payload.payoutMethod() != null ? payload.payoutMethod() : "bank_transfer");
      submittedDetails.put("payout_country", payload.payoutCountry());
      submittedDetails.put("account_holder_name", payload.accountHolderName());
      submittedDetails.put("kyc_provider", "Didit");
      submittedDetails.put("kyc_workflow_id", diditService.getWorkflowId());
      submittedDetails.put("consent_text", "Seller consented to EZKEY sharing details with Didit for live document, liveness, face match, and KYC checks.");
      submittedDetails.put("consent_at", java.time.Instant.now().toString());

      SellerVerificationService.UpdateResult result = sellerVerificationService.applyUpdate(
          new SellerVerificationService.UpdateInput(
              user.id(), session.sessionId(), session.status(), session.sessionNumber(),
              session.workflowId(), session.workflowVersion(), session.vendorData(),
              verificationUrl(created.raw()), session.metadata(), submittedDetails, created.raw(),
              null, null, null, null,
              payload.storeName(), email, payoutMethodForDatabase(payload.payoutMethod())));

      Map<String, Object> response = new LinkedHashMap<>();
      response.put("sessionId", session.sessionId());
      response.put("status", session.status());
      response.put("applicationStatus", result.applicationStatus());
      response.put("url", session.url());
      response.put("mode", "didit");
      response.put("diditConfigured", true);
      return ResponseEntity.ok(response);

    } catch (IllegalStateException e) {
      if (e.getMessage() != null && e.getMessage().contains("DIDIT_API_KEY")) {
        return error(500, "Didit is not configured. Add DIDIT_API_KEY.");
      }
      log.error("Seller verification could not be saved: {}", e.getMessage());
      return error(500, "Unable to save your seller application. Please try again.");
    } catch (DiditService.DiditException e) {
      // Didit's own error text is logged by DiditService, not shown to the user.
      return error(502, "Unable to start Didit identity verification right now. Please try again in a moment.");
    } catch (RuntimeException e) {
      log.error("Starting seller verification failed", e);
      return error(500, "Unable to start seller verification. Please try again.");
    }
  }

  // -----------------------------------------------------------------------
  // POST /api/kyc/didit/approve — replaces app/api/kyc/didit/approve/route.ts
  // -----------------------------------------------------------------------
  /**
   * The TypeScript route let any signed-in user mark themselves as an approved seller without any
   * identity check. Two-stage verification removes that: identity is checked by Didit, then an
   * admin approves in the admin panel. This route now always refuses.
   */
  @PostMapping("/approve")
  public ResponseEntity<Map<String, Object>> selfApprove() {
    return error(403,
        "Seller verification must be completed with Didit and is then reviewed by an admin.");
  }

  // -----------------------------------------------------------------------
  // GET /api/kyc/didit/status — port of app/api/kyc/didit/status/route.ts
  // -----------------------------------------------------------------------
  @GetMapping("/status")
  public ResponseEntity<Map<String, Object>> getStatus(
      HttpServletRequest request, @RequestParam(value = "sessionId", required = false) String sessionId) {

    SupabaseClient.SupabaseUser user = resolveUser(request);
    if (user == null) {
      return error(401, "Please log in to view seller verification status.");
    }

    if (!SupabaseClient.isUuid(user.id())) {
      return error(401, "Please log in to view seller verification status.");
    }
    // Every status check calls Didit; cap it per account.
    if (rateLimiter.tryAcquire(
        com.ezkey.seller.security.SellerRateLimiter.Limit.KYC_STATUS, user.id()) > 0) {
      return error(429, "Too many requests. Please try again in a minute.");
    }
    // Load from seller_verifications (admin REST). A database failure is a 500, not "not found".
    JsonNode verification;
    try {
      verification = supabase.selectSellerVerificationByUser(user.id(), isBlank(sessionId) ? null : sessionId);
    } catch (RuntimeException e) {
      return error(500, "Unable to load seller verification status.");
    }
    if (verification == null) {
      return error(404, "No seller verification session was found.");
    }

    String diditSessionId = verification.path("didit_session_id").asText(null);
    String status = verification.path("status").asText("Not Started");
    String applicationStatus = verification.path("application_status").asText("pending");
    String verificationUrl = verification.path("verification_url").isNull() ? null : verification.path("verification_url").asText(null);
    JsonNode submittedDetails = verification.path("submitted_details");

    if (!props.hasAdminClient()) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put("sessionId", diditSessionId);
      body.put("status", status);
      body.put("applicationStatus", applicationStatus);
      body.put("verificationUrl", verificationUrl);
      body.put("refreshError", "Status refresh is not configured. Add SUPABASE_SERVICE_ROLE_KEY.");
      return ResponseEntity.ok(body);
    }

    try {
      DiditModels.Fetched<DiditModels.DecisionResponse> fetched = diditService.retrieveDecision(diditSessionId);
      DiditModels.DecisionResponse decision = fetched.data();
      String newStatus = decision.status() != null ? decision.status() : status;
      SellerVerificationService.UpdateResult update = sellerVerificationService.applyUpdate(
          new SellerVerificationService.UpdateInput(
              user.id(), diditSessionId, newStatus, decision.sessionNumber(),
              decision.workflowId(), decision.workflowVersion(), decision.vendorData(),
              decision.sessionUrl() != null ? decision.sessionUrl() : verificationUrl,
              decision.metadata(), null, null, null, fetched.raw(),
              null, null,
              textField(submittedDetails, "store_name"), textField(submittedDetails, "email"),
              payoutFromDetails(submittedDetails)));

      Map<String, Object> body = new LinkedHashMap<>();
      body.put("sessionId", diditSessionId);
      body.put("status", newStatus);
      body.put("applicationStatus", update.applicationStatus());
      body.put("approved", update.approved());
      body.put("verificationUrl", decision.sessionUrl() != null ? decision.sessionUrl() : verificationUrl);
      return ResponseEntity.ok(body);

    } catch (Exception e) {
      Map<String, Object> body = new LinkedHashMap<>();
      body.put("sessionId", diditSessionId);
      body.put("status", status);
      body.put("applicationStatus", applicationStatus);
      body.put("verificationUrl", verificationUrl);
      log.warn("Didit status refresh failed: {}", e.toString());
      body.put("refreshError", "Unable to refresh Didit status yet.");
      return ResponseEntity.ok(body);
    }
  }

  // ---- helpers mirroring the TS helpers 1:1 ----

  private SupabaseClient.SupabaseUser resolveUser(HttpServletRequest request) {
    return supabase.resolveUser(request.getHeader("Authorization"), request.getHeader("Cookie"));
  }

  /**
   * Port of {@code getOrigin} in the session route: the browser's origin (the Next.js site), used
   * as-is on localhost, otherwise {@code NEXT_PUBLIC_SITE_URL}. Behind the Next.js proxy the Host
   * header is this backend, so the original host is taken from X-Forwarded-Host instead.
   */
  private String getOrigin(HttpServletRequest request) {
    String origin = request.getHeader("Origin");
    if (origin == null || origin.isBlank()) {
      String forwardedHost = request.getHeader("X-Forwarded-Host");
      String forwardedProto = request.getHeader("X-Forwarded-Proto");
      if (forwardedHost != null && !forwardedHost.isBlank()) {
        String proto = forwardedProto != null && !forwardedProto.isBlank()
            ? forwardedProto.split(",")[0].trim() : "https";
        origin = proto + "://" + forwardedHost.split(",")[0].trim();
      } else {
        origin = props.getSiteUrl();
      }
    }
    origin = origin.replaceAll("/+$", "");
    // Exact host match: "http://localhost.evil.example" must not count as local.
    if (origin.matches("^http://(localhost|127\\.0\\.0\\.1)(:\\d{1,5})?$")) return origin;
    String siteUrl = props.getSiteUrl();
    return siteUrl != null && !siteUrl.isBlank() ? siteUrl.replaceAll("/+$", "") : origin;
  }

  /** Malformed or wrong-type request body: same message as the TypeScript route. */
  @ExceptionHandler({
    org.springframework.http.converter.HttpMessageNotReadableException.class,
    org.springframework.web.HttpMediaTypeNotSupportedException.class
  })
  public ResponseEntity<Map<String, Object>> invalidBody(Exception e) {
    return error(400, "Invalid seller application payload.");
  }

  private static String normalizePhone(String phone) {
    if (phone == null || phone.isBlank()) return null;
    String compact = phone.replaceAll("[\\s().\\-]", "");
    return compact.matches("^\\+\\d{7,15}$") ? compact : null;
  }

  private static String payoutMethodForDatabase(String payoutMethod) {
    return "bank_transfer";
  }

  /** Port of {@code getVerificationUrl}: {@code url}, else {@code session_url}. */
  private static String verificationUrl(JsonNode payload) {
    if (payload == null) return null;
    if (payload.path("url").isTextual()) return payload.get("url").asText();
    if (payload.path("session_url").isTextual()) return payload.get("session_url").asText();
    return null;
  }

  private static String textField(JsonNode node, String key) {
    if (node == null || node.isNull()) return null;
    JsonNode value = node.path(key);
    if (value.isTextual() && !value.asText().isBlank()) return value.asText().trim();
    return null;
  }

  /** Local bank transfer is the only payout method; PayHere collects payments but cannot pay out. */
  private static String payoutFromDetails(JsonNode submittedDetails) {
    return "bank_transfer";
  }

  private record SellerApplicationPayload(
      String legalName, String email, String phone, String country, String dateOfBirth,
      String documentType, String storeName, String sellerType, List<String> productCategories,
      String deliveryPlan, String residentialAddress, String businessName, String registrationNumber,
      String payoutMethod, String payoutCountry, String accountHolderName,
      boolean sellerRulesAccepted, boolean kycConsent) {}

  private SellerApplicationPayload parsePayload(Map<String, Object> body) {
    try {
      return new SellerApplicationPayload(
          str(body, "legalName"), str(body, "email"), str(body, "phone"), str(body, "country"),
          str(body, "dateOfBirth"), str(body, "documentType"), str(body, "storeName"), str(body, "sellerType"),
          strArray(body, "productCategories"), str(body, "deliveryPlan"), str(body, "residentialAddress"),
          str(body, "businessName"), str(body, "registrationNumber"), str(body, "payoutMethod"),
          str(body, "payoutCountry"), str(body, "accountHolderName"),
          Boolean.TRUE.equals(body.get("sellerRulesAccepted")), Boolean.TRUE.equals(body.get("kycConsent")));
    } catch (Exception e) {
      return null;
    }
  }

  private static String str(Map<String, Object> body, String key) {
    Object value = body.get(key);
    if (!(value instanceof String s) || s.isBlank()) return null;
    if (s.length() > MAX_FIELD_LENGTH) throw new IllegalArgumentException(key + " is too long");
    return s.trim();
  }

  @SuppressWarnings("unchecked")
  private static List<String> strArray(Map<String, Object> body, String key) {
    Object value = body.get(key);
    if (value instanceof List<?> list) {
      List<String> out = new ArrayList<>();
      if (list.size() > MAX_LIST_ITEMS) throw new IllegalArgumentException(key + " is too long");
      for (Object item : list) {
        if (!(item instanceof String s)) continue;
        if (s.length() > MAX_FIELD_LENGTH) throw new IllegalArgumentException(key + " is too long");
        out.add(s);
      }
      return out;
    }
    return List.of();
  }

  private static boolean isBlank(String value) { return value == null || value.isBlank(); }
  private static boolean notBlank(String value) { return value != null && !value.isBlank(); }

  private ResponseEntity<Map<String, Object>> error(int status, String message) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", message);
    return ResponseEntity.status(status).body(body);
  }
}
