package com.ezkey.didit;

import com.ezkey.config.AppProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Port of {@code lib/didit.ts} — every validation, mapping and Didit HTTP call kept 1:1.
 */
@Service
public class DiditService {

  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(DiditService.class);

  /** A failed Didit call. The message is for logs only; callers return a generic error. */
  public static class DiditException extends RuntimeException {
    private final int status;

    public DiditException(int status, String message) {
      super(message);
      this.status = status;
    }

    public int getStatus() {
      return status;
    }
  }


  private final AppProperties props;
  private final ObjectMapper objectMapper;
  private final HttpClient httpClient;

  public DiditService(AppProperties props, ObjectMapper objectMapper) {
    this.props = props;
    this.objectMapper = objectMapper;
    this.httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
  }

  /** Port of {@code getDiditWorkflowId()}: {@code DIDIT_WORKFLOW_ID}, else the EZKEY default. */
  public String getWorkflowId() {
    return props.getDidit().getWorkflowId();
  }

  // ---- public API mirroring lib/didit.ts ---------------------------------

  public DiditModels.Fetched<DiditModels.CreateSessionResponse> createSession(
      DiditModels.CreateSessionInput input) {
    String idCountry = normalizeCountryToIso3(input.idCountry());
    Map<String, Object> expectedDetails = new LinkedHashMap<>(splitName(input.legalName()));
    if (input.dateOfBirth() != null) expectedDetails.put("date_of_birth", input.dateOfBirth());
    if (idCountry != null) expectedDetails.put("id_country", idCountry);
    expectedDetails.put("expected_document_types", expectedDocumentTypes(input.documentType()));

    Map<String, Object> contactDetails = new LinkedHashMap<>();
    if (input.email() != null) contactDetails.put("email", input.email());
    if (input.phone() != null) contactDetails.put("phone", input.phone());
    contactDetails.put("send_notification_emails", true);
    contactDetails.put("email_lang", "en");

    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("context", "seller_onboarding");
    metadata.put("user_id", input.userId());
    metadata.put("store_name", input.storeName());
    metadata.put("seller_type", input.sellerType());
    metadata.put("payout_country", input.payoutCountry());
    metadata.put("requested_document_type", input.documentType() != null ? input.documentType() : "national_id_or_driving_license");

    Map<String, Object> body = new LinkedHashMap<>();
    body.put("workflow_id", getWorkflowId());
    body.put("vendor_data", input.userId());
    body.put("callback", input.origin() + "/become-a-seller/kyc-result");
    body.put("callback_method", "both");
    body.put("language", "en");
    body.put("contact_details", contactDetails);
    body.put("expected_details", expectedDetails);
    body.put("metadata", metadata);

    return diditFetch("/v3/session/", "POST", body, DiditModels.CreateSessionResponse.class);
  }

  public DiditModels.Fetched<DiditModels.DecisionResponse> retrieveDecision(String sessionId) {
    return diditFetch("/v3/session/" + encode(sessionId) + "/decision/", "GET", null, DiditModels.DecisionResponse.class);
  }

  /**
   * Manually sets a session's status in Didit ({@code PATCH /v3/session/{id}/update-status/}), the
   * API form of approving or declining an "In Review" session in the Didit console. Didit only
   * answers with the session id; call {@link #retrieveDecision} for the new state.
   *
   * @param newStatus {@code "Approved"} or {@code "Declined"}
   */
  public void updateStatus(String sessionId, String newStatus, String comment) {
    if (!"Approved".equals(newStatus) && !"Declined".equals(newStatus)) {
      throw new IllegalArgumentException("newStatus must be Approved or Declined");
    }
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("new_status", newStatus);
    if (comment != null && !comment.isBlank()) body.put("comment", comment);
    diditFetch("/v3/session/" + encode(sessionId) + "/update-status/", "PATCH", body, JsonNode.class);
  }

  // ---- mappings ported verbatim from lib/didit.ts -------------------------

  public static String normalizeCountryToIso3(String country) {
    if (country == null || country.isBlank()) return null;
    String value = country.trim();
    String normalized = value.toLowerCase(Locale.ROOT);
    Map<String, String> aliases = Map.ofEntries(
        Map.entry("malaysia", "MYS"), Map.entry("mys", "MYS"),
        Map.entry("sri_lanka", "LKA"), Map.entry("sri lanka", "LKA"), Map.entry("lka", "LKA"),
        Map.entry("united states", "USA"), Map.entry("usa", "USA"), Map.entry("us", "USA"),
        Map.entry("india", "IND"), Map.entry("ind", "IND"),
        Map.entry("singapore", "SGP"), Map.entry("sgp", "SGP"));
    if (aliases.containsKey(normalized)) return aliases.get(normalized);
    if (value.matches("(?i)^[a-z]{3}$")) return value.toUpperCase(Locale.ROOT);
    return null;
  }

  /**
   * Maps a Didit session status to {@code seller_verifications.application_status}.
   *
   * <p>Two-stage verification: Didit can never produce {@code "verified"}. A Didit
   * {@code "Approved"} result only means the identity check passed and the application now waits
   * for an admin ({@code "submitted"}); {@code "verified"} is set only by the admin decision
   * endpoint.
   */
  public static String mapDiditStatusToVerificationStatus(String status) {
    if (status == null) return "pending";
    return switch (status) {
      case "Approved" -> "submitted"; // waiting for admin review
      case "Declined", "Expired", "Abandoned", "Kyc Expired", "KYC Expired" -> "rejected";
      case "In Progress", "In Review", "Resubmitted", "Awaiting User" -> "submitted";
      default -> "pending";
    };
  }

  /** True when Didit's own check passed (the first of the two stages). */
  public static boolean isDiditApproved(String status) {
    return "Approved".equals(status);
  }

  public static boolean isSubmittedStatus(String status) {
    return "submitted".equals(mapDiditStatusToVerificationStatus(status));
  }

  // ---- private helpers -----------------------------------------------------

  private static Map<String, Object> splitName(String fullName) {
    if (fullName == null || fullName.isBlank()) return Map.of();
    String[] parts = fullName.trim().split("\\s+");
    if (parts.length == 1) return Map.of("first_name", parts[0]);
    return Map.of("first_name", parts[0], "last_name", String.join(" ", java.util.Arrays.copyOfRange(parts, 1, parts.length)));
  }

  private static List<String> expectedDocumentTypes(String documentType) {
    if (documentType == null) return List.of("ID", "DL");
    return switch (documentType) {
      case "passport" -> List.of("P");
      case "driving_license" -> List.of("DL");
      case "national_id" -> List.of("ID");
      default -> List.of("ID", "DL");
    };
  }

  /**
   * Calls Didit and returns the typed fields plus the full JSON (stored as provider_payload /
   * raw_decision, so the admin review sees all of Didit's evidence). Didit's error text is logged,
   * never returned to the browser.
   */
  private <T> DiditModels.Fetched<T> diditFetch(String path, String method, Object body, Class<T> type) {
    String apiKey = props.getDidit().getApiKey();
    if (apiKey == null || apiKey.isBlank()) throw new IllegalStateException("Missing DIDIT_API_KEY");
    String base = props.getDidit().getApiBaseUrl();
    try {
      String json = body != null ? objectMapper.writeValueAsString(body) : null;
      HttpRequest.Builder builder = HttpRequest.newBuilder()
          .uri(URI.create(base + path))
          .header("Accept", "application/json")
          .header("Content-Type", "application/json")
          .header("x-api-key", apiKey)
          .timeout(Duration.ofSeconds(20));
      if ("GET".equals(method)) builder.GET();
      else builder.method(method, HttpRequest.BodyPublishers.ofString(json != null ? json : ""));
      HttpResponse<String> res = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() < 200 || res.statusCode() >= 300) {
        String message = "Didit request failed with " + res.statusCode();
        try {
          JsonNode node = objectMapper.readTree(res.body());
          if (node.has("detail") && node.get("detail").isTextual()) message = node.get("detail").asText();
          else if (node.has("message") && node.get("message").isTextual()) message = node.get("message").asText();
          else message = node.toString();
        } catch (Exception ignored) {
          if (res.body() != null && !res.body().isBlank()) message = res.body();
        }
        log.warn("Didit {} {} failed: {}", method, path.replaceAll("/session/[^/]+/", "/session/*/"), message);
        throw new DiditException(res.statusCode(), message);
      }
      JsonNode raw = objectMapper.readTree(res.body());
      return new DiditModels.Fetched<>(objectMapper.treeToValue(raw, type), raw);
    } catch (RuntimeException re) {
      throw re;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new DiditException(0, "interrupted");
    } catch (Exception e) {
      log.warn("Didit {} request failed: {}", method, e.toString());
      throw new DiditException(0, e.toString());
    }
  }

  private static String encode(String value) {
    // Like encodeURIComponent: a space becomes %20, not '+'.
    try { return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20"); }
    catch (Exception e) { return value; }
  }
}
