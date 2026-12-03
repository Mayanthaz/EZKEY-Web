package com.ezkey.supabase;

import com.ezkey.config.AppProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Minimal Supabase REST client. Port of {@code lib/supabase/{server,admin,proxy}.ts} and every
 * {@code supabase.from(...)} call in the Next.js routes. Uses {@code SUPABASE_SERVICE_ROLE_KEY}
 * when {@code admin} semantics are needed and the caller's JWT otherwise, exactly like the
 * original code did.
 */
@Component
public class SupabaseClient {

  private static final Logger log = LoggerFactory.getLogger(SupabaseClient.class);
  private static final Pattern UUID_PATTERN =
      Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");

  private final AppProperties props;
  private final ObjectMapper objectMapper;
  private final HttpClient httpClient;

  public SupabaseClient(AppProperties props, ObjectMapper objectMapper) {
    this.props = props;
    this.objectMapper = objectMapper;
    this.httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
  }

  public record SupabaseUser(String id, String email) {}

  /** Mirrors {@code supabase.auth.getUser()} in the Next.js routes. */
  public SupabaseUser getUserFromAuthorization(String authorizationHeader) {
    if (authorizationHeader == null || !authorizationHeader.startsWith("Bearer ")) {
      return null;
    }
    String token = authorizationHeader.substring(7).trim();
    if (token.isEmpty()) {
      return null;
    }
    return fetchUser(token);
  }

  /**
   * Reads the Supabase SSR session cookie ({@code sb-<project-ref>-auth-token}) and verifies its
   * access token with Supabase Auth. Only Supabase auth cookies are considered; any other cookie
   * (for example the admin session cookie) is ignored.
   */
  public SupabaseUser getUserFromCookies(String cookieHeader) {
    String accessToken =
        SupabaseSessionCookies.extractAccessToken(
            cookieHeader, SupabaseSessionCookies.storageKeyFor(props.getSupabase().getUrl()),
            objectMapper);
    return accessToken == null ? null : tryFetchUser(accessToken);
  }

  public SupabaseUser resolveUser(String authorizationHeader, String cookieHeader) {
    SupabaseUser byHeader = getUserFromAuthorization(authorizationHeader);
    if (byHeader != null) return byHeader;
    return getUserFromCookies(cookieHeader);
  }

  private SupabaseUser tryFetchUser(String token) {
    if (token == null || token.isBlank() || token.chars().filter(c -> c == '.').count() < 2) {
      return null;
    }
    try {
      return fetchUser(token);
    } catch (Exception e) {
      return null;
    }
  }

  private SupabaseUser fetchUser(String token) {
    try {
      String url = props.getSupabase().getUrl();
      String anonKey = props.getSupabase().getAnonKey();
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(url + "/auth/v1/user"))
              .header("apikey", anonKey)
              .header("Authorization", "Bearer " + token)
              .GET()
              .timeout(Duration.ofSeconds(10))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() != 200) return null;
      JsonNode body = objectMapper.readTree(res.body());
      String id = body.path("id").asText(null);
      String email = body.path("email").asText(null);
      if (id == null || id.isBlank()) return null;
      return new SupabaseUser(id, email);
    } catch (Exception e) {
      return null;
    }
  }

  /** Exchange OAuth code for session — port of {@code supabase.auth.exchangeCodeForSession(code)}. */
  public ExchangeResult exchangeCodeForSession(String code) {
    try {
      String url = props.getSupabase().getUrl();
      String anonKey = props.getSupabase().getAnonKey();
      ObjectNode payload = objectMapper.createObjectNode();
      payload.put("auth_code", code);
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(url + "/auth/v1/token?grant_type=pkce"))
              .header("apikey", anonKey)
              .header("Content-Type", "application/json")
              .POST(HttpRequest.BodyPublishers.ofString(payload.toString()))
              .timeout(Duration.ofSeconds(15))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() == 200) {
        JsonNode body = objectMapper.readTree(res.body());
        String accessToken = body.path("access_token").asText(null);
        String refreshToken = body.path("refresh_token").asText(null);
        return new ExchangeResult(true, accessToken, refreshToken, null);
      }
      JsonNode err = null;
      try {
        err = objectMapper.readTree(res.body());
      } catch (Exception ignored) {}
      String msg = err != null ? err.path("msg").asText(err.path("error_description").asText(res.body())) : res.body();
      return new ExchangeResult(false, null, null, msg);
    } catch (Exception e) {
      return new ExchangeResult(false, null, null, e.getMessage());
    }
  }

  public record ExchangeResult(
      boolean success, String accessToken, String refreshToken, String error) {}

  /** Verify OTP — port of {@code supabase.auth.verifyOtp({ token_hash, type })}. */
  public VerifyOtpResult verifyOtp(String tokenHash, String type) {
    try {
      String url = props.getSupabase().getUrl();
      String anonKey = props.getSupabase().getAnonKey();
      ObjectNode payload = objectMapper.createObjectNode();
      payload.put("token_hash", tokenHash);
      payload.put("type", type);
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(url + "/auth/v1/verify"))
              .header("apikey", anonKey)
              .header("Content-Type", "application/json")
              .POST(HttpRequest.BodyPublishers.ofString(payload.toString()))
              .timeout(Duration.ofSeconds(15))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() == 200) {
        JsonNode body = objectMapper.readTree(res.body());
        String accessToken = body.path("access_token").asText(null);
        String refreshToken = body.path("refresh_token").asText(null);
        return new VerifyOtpResult(true, accessToken, refreshToken, null);
      }
      String msg = res.body();
      try {
        JsonNode err = objectMapper.readTree(res.body());
        msg = err.path("msg").asText(err.path("error_description").asText(msg));
      } catch (Exception ignored) {}
      return new VerifyOtpResult(false, null, null, msg);
    } catch (Exception e) {
      return new VerifyOtpResult(false, null, null, e.getMessage());
    }
  }

  public record VerifyOtpResult(
      boolean success, String accessToken, String refreshToken, String error) {}

  // -------------------------------------------------------------------------
  // PostgREST helpers (service_role)
  // -------------------------------------------------------------------------

  private boolean hasAdmin() {
    return props.hasAdminClient();
  }

  private String adminKey() {
    return props.getSupabase().getServiceRoleKey();
  }

  private String restBase() {
    return props.getSupabase().getUrl() + "/rest/v1";
  }

  /**
   * Latest verification of a user (or the one with {@code sessionId}). Returns {@code null} when
   * there is none; throws {@link IllegalStateException} when the database call fails.
   */
  public JsonNode selectSellerVerificationByUser(String userId, String sessionId) {
    String filter = "user_id=eq." + enc(requireUuid(userId));
    if (sessionId != null) {
      filter += "&didit_session_id=eq." + enc(sessionId);
    }
    String query =
        "select=didit_session_id,status,application_status,verification_url,submitted_details,created_at&"
            + filter
            + "&order=created_at.desc&limit=1";
    return firstRowOrThrow("seller_verifications", query);
  }

  /** {@code null} when no verification has this session id; throws when the database fails. */
  public JsonNode selectSellerVerificationBySessionId(String sessionId) {
    return firstRowOrThrow(
        "seller_verifications", "select=user_id&didit_session_id=eq." + enc(sessionId) + "&limit=1");
  }

  private JsonNode firstRowOrThrow(String table, String query) {
    try {
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(restBase() + "/" + table + "?" + query))
              .header("apikey", adminKey())
              .header("Authorization", "Bearer " + adminKey())
              .GET()
              .timeout(Duration.ofSeconds(10))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() != 200) {
        log.warn("PostgREST select {} -> {} {}", table, res.statusCode(), res.body());
        throw new IllegalStateException("Database request failed.");
      }
      JsonNode arr = objectMapper.readTree(res.body());
      return arr.isArray() && !arr.isEmpty() ? arr.get(0) : null;
    } catch (IllegalStateException e) {
      throw e;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Database request interrupted.");
    } catch (Exception e) {
      log.warn("PostgREST select {} failed: {}", table, e.toString());
      throw new IllegalStateException("Database request failed.");
    }
  }

  /** Percent-encodes a value placed in a PostgREST filter, so it cannot add query parameters. */
  public static String enc(String value) {
    return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
  }

  /** Returns the value if it is a UUID; otherwise throws {@link IllegalArgumentException}. */
  public static String requireUuid(String value) {
    if (value == null || !UUID_PATTERN.matcher(value).matches()) {
      throw new IllegalArgumentException("Not a valid id.");
    }
    return value;
  }

  public static boolean isUuid(String value) {
    return value != null && UUID_PATTERN.matcher(value).matches();
  }

  public RestInsertResult insertWebhookEvent(Map<String, Object> record) {
    try {
      String body = objectMapper.writeValueAsString(record);
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(restBase() + "/didit_webhook_events"))
              .header("apikey", adminKey())
              .header("Authorization", "Bearer " + adminKey())
              .header("Content-Type", "application/json")
              .header("Prefer", "return=representation")
              .POST(HttpRequest.BodyPublishers.ofString(body))
              .timeout(Duration.ofSeconds(10))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      return new RestInsertResult(res.statusCode(), res.body());
    } catch (Exception e) {
      log.warn("PostgREST webhook event write failed: {}", e.toString());
      return new RestInsertResult(500, "");
    }
  }

  public RestInsertResult updateWebhookEvent(String idempotencyKey, Map<String, Object> patch) {
    try {
      String body = objectMapper.writeValueAsString(patch);
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(restBase() + "/didit_webhook_events?idempotency_key=eq." + enc(idempotencyKey)))
              .header("apikey", adminKey())
              .header("Authorization", "Bearer " + adminKey())
              .header("Content-Type", "application/json")
              .header("Prefer", "return=representation")
              .method("PATCH", HttpRequest.BodyPublishers.ofString(body))
              .timeout(Duration.ofSeconds(10))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      return new RestInsertResult(res.statusCode(), res.body());
    } catch (Exception e) {
      log.warn("PostgREST webhook event write failed: {}", e.toString());
      return new RestInsertResult(500, "");
    }
  }

  public record RestInsertResult(int statusCode, String body) {
    public boolean isConflict() { return statusCode == 409; }
    public boolean isSuccess() { return statusCode >= 200 && statusCode < 300; }

    /**
     * True only for a unique-key violation (Postgres code 23505), i.e. this webhook event was
     * already stored. Other 409s (for example a foreign-key violation, 23503) are real failures.
     */
    public boolean isUniqueViolation() {
      return body != null && body.contains("\"code\":\"23505\"");
    }
  }

  /** Generic upsert via PostgREST - mirrors supabase.from(...).upsert(record, { onConflict }). */
  public void upsert(String table, Map<String, Object> record, String onConflict) {
    try {
      String body = objectMapper.writeValueAsString(record);
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(restBase() + "/" + table + "?on_conflict=" + enc(onConflict)))
              .header("apikey", adminKey())
              .header("Authorization", "Bearer " + adminKey())
              .header("Content-Type", "application/json")
              .header("Prefer", "resolution=merge-duplicates,return=minimal")
              .POST(HttpRequest.BodyPublishers.ofString(body))
              .timeout(Duration.ofSeconds(10))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() < 200 || res.statusCode() >= 300) {
        log.warn("PostgREST upsert {} -> {} {}", table, res.statusCode(), res.body());
        throw new IllegalStateException("Database write failed.");
      }
    } catch (RuntimeException re) {
      throw re;
    } catch (Exception e) {
      throw new RuntimeException(e);
    }
  }

  public void updateProfileRole(String userId, Map<String, Object> patch) {
    try {
      String body = objectMapper.writeValueAsString(patch);
      HttpRequest req =
          HttpRequest.newBuilder()
              .uri(URI.create(restBase() + "/profiles?id=eq." + requireUuid(userId)))
              .header("apikey", adminKey())
              .header("Authorization", "Bearer " + adminKey())
              .header("Content-Type", "application/json")
              .header("Prefer", "return=minimal")
              .method("PATCH", HttpRequest.BodyPublishers.ofString(body))
              .timeout(Duration.ofSeconds(10))
              .build();
      HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() < 200 || res.statusCode() >= 300) {
        log.warn("PostgREST profile update -> {} {}", res.statusCode(), res.body());
        throw new IllegalStateException("Database write failed.");
      }
    } catch (RuntimeException re) {
      throw re;
    } catch (Exception e) {
      throw new RuntimeException(e);
    }
  }
}
