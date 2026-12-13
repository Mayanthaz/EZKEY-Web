package com.ezkey.admin;

import com.ezkey.config.AppProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Calls the admin workflow functions in Supabase ({@code public.admin_*}, migration 009) as the
 * signed-in admin. The request carries the admin's own access token, so inside the database
 * {@code auth.uid()} is that admin: each function checks the admin is active and allowed to do the
 * action, applies it in one transaction and writes the audit entry. No service-role key is used.
 */
@Component
public class AdminRpcClient {

  private static final Logger log = LoggerFactory.getLogger(AdminRpcClient.class);
  private static final Pattern FUNCTION_NAME = Pattern.compile("^admin_[a-z_]+$");
  private static final Pattern IP = Pattern.compile("^[0-9a-fA-F:.]{2,45}$");
  /** Evidence files are stored as {@code <user id>/<file name>} (migration 010). */
  private static final Pattern EVIDENCE_PATH =
      Pattern.compile("^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]{1,120}$");
  static final String EVIDENCE_BUCKET = "dispute-evidence";

  /** Sent to the database so the audit entry records where the admin acted from. */
  static final String IP_HEADER = "x-admin-ip";

  private final AppProperties props;
  private final ObjectMapper mapper;
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

  public AdminRpcClient(AppProperties props, ObjectMapper mapper) {
    this.props = props;
    this.mapper = mapper;
  }

  /**
   * Runs {@code public.<function>(args)} as the admin who owns {@code accessToken}. Null values in
   * {@code args} are sent as SQL NULL. Database errors come back as {@link AdminException} with the
   * HTTP status and code the function chose.
   */
  public JsonNode call(String function, Map<String, ?> args, String accessToken, String clientIp) {
    if (!FUNCTION_NAME.matcher(function).matches()) {
      throw new IllegalArgumentException("Not an admin function: " + function);
    }
    if (!props.hasEnvVars()) {
      throw new AdminException(503, "NOT_CONFIGURED",
          "Backend is missing Supabase configuration (URL and anon key).");
    }
    if (accessToken == null || accessToken.isBlank()) {
      throw new AdminException(401, "UNAUTHORIZED", "Admin authentication required.");
    }

    HttpRequest.Builder request =
        HttpRequest.newBuilder()
            .uri(URI.create(props.getSupabase().getUrl() + "/rest/v1/rpc/" + function))
            .header("apikey", props.getSupabase().getAnonKey())
            .header("Authorization", "Bearer " + accessToken)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .timeout(Duration.ofSeconds(20))
            .POST(HttpRequest.BodyPublishers.ofString(toJson(args == null ? Map.of() : args)));
    if (clientIp != null && IP.matcher(clientIp).matches()) {
      request.header(IP_HEADER, clientIp);
    }

    HttpResponse<String> res;
    try {
      res = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new AdminException(502, "DATABASE_ERROR", "Database request interrupted.");
    } catch (Exception e) {
      log.warn("Admin RPC {} failed: {}", function, e.toString());
      throw new AdminException(502, "DATABASE_ERROR", "Database is unreachable.");
    }

    if (res.statusCode() >= 300) {
      AdminException error = toException(res.statusCode(), res.body(), mapper);
      if (error.getStatus() >= 500) {
        log.warn("Admin RPC {} -> {} {}", function, res.statusCode(), res.body());
      }
      throw error;
    }
    try {
      String body = res.body();
      return body == null || body.isBlank() ? mapper.nullNode() : mapper.readTree(body);
    } catch (Exception e) {
      throw new AdminException(502, "DATABASE_ERROR", "Unexpected database response.");
    }
  }

  /**
   * Short-lived links to dispute evidence in the private {@value #EVIDENCE_BUCKET} bucket, signed
   * with the admin's own token (the bucket's read policy lets active admins in). Returns path to
   * URL; files that cannot be signed are left out.
   */
  public Map<String, String> signEvidence(List<String> paths, String accessToken, int expiresIn) {
    Map<String, String> out = new LinkedHashMap<>();
    List<String> valid =
        paths == null ? List.of() : paths.stream().filter(p -> p != null && EVIDENCE_PATH.matcher(p).matches()).distinct().toList();
    if (valid.isEmpty() || !props.hasEnvVars() || accessToken == null || accessToken.isBlank()) {
      return out;
    }
    String base = props.getSupabase().getUrl() + "/storage/v1";
    HttpRequest request =
        HttpRequest.newBuilder()
            .uri(URI.create(base + "/object/sign/" + EVIDENCE_BUCKET))
            .header("apikey", props.getSupabase().getAnonKey())
            .header("Authorization", "Bearer " + accessToken)
            .header("Content-Type", "application/json")
            .timeout(Duration.ofSeconds(20))
            .POST(HttpRequest.BodyPublishers.ofString(
                toJson(Map.of("expiresIn", expiresIn, "paths", valid))))
            .build();
    try {
      HttpResponse<String> res = http.send(request, HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() >= 300) {
        log.warn("Evidence signing -> {} {}", res.statusCode(), res.body());
        return out;
      }
      for (JsonNode item : mapper.readTree(res.body())) {
        String path = item.path("path").asText("");
        String signed = item.path("signedURL").asText("");
        if (!path.isEmpty() && signed.startsWith("/")) {
          out.put(path, base + signed);
        }
      }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    } catch (Exception e) {
      log.warn("Evidence signing failed: {}", e.toString());
    }
    return out;
  }

  /**
   * Maps a PostgREST error to an {@link AdminException}. The workflow functions raise SQLSTATE
   * {@code PTxxx} (PostgREST answers with status xxx) and put a machine-readable code in HINT.
   * Anything else (constraint violations, bad input) is reported without database internals.
   */
  static AdminException toException(int status, String body, ObjectMapper mapper) {
    JsonNode error;
    try {
      error = body == null || body.isBlank() ? mapper.createObjectNode() : mapper.readTree(body);
    } catch (Exception e) {
      error = mapper.createObjectNode();
    }
    String sqlState = error.path("code").asText("");
    String hint = error.path("hint").asText("");
    String message = error.path("message").asText("");

    if (sqlState.startsWith("PT") && !message.isBlank()) {
      return new AdminException(status, hint.isBlank() ? codeFor(status) : hint, message);
    }
    if (status == 401 || "PGRST301".equals(sqlState) || "PGRST303".equals(sqlState)) {
      return new AdminException(401, "UNAUTHORIZED", "Session expired. Please log in again.");
    }
    if ("23505".equals(sqlState)) {
      return new AdminException(409, "DUPLICATE", "That value is already in use.");
    }
    if (sqlState.startsWith("22") || sqlState.startsWith("23")) {
      return new AdminException(400, "BAD_REQUEST", "The request has an invalid value.");
    }
    if ("PGRST202".equals(sqlState)) {
      return new AdminException(503, "NOT_MIGRATED",
          "The admin workflow functions are missing. Apply migration 009 to the database.");
    }
    return new AdminException(502, "DATABASE_ERROR", "Database request failed.");
  }

  private static String codeFor(int status) {
    return switch (status) {
      case 400 -> "BAD_REQUEST";
      case 401 -> "UNAUTHORIZED";
      case 403 -> "FORBIDDEN";
      case 404 -> "NOT_FOUND";
      case 409 -> "CONFLICT";
      default -> "ERROR";
    };
  }

  private String toJson(Object body) {
    try {
      return mapper.writeValueAsString(body);
    } catch (Exception e) {
      throw new AdminException(500, "SERVER_ERROR", "Could not serialize request.");
    }
  }
}
