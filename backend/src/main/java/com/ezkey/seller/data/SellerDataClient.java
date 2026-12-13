package com.ezkey.seller.data;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.error.SellerException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * PostgREST access for the seller API.
 *
 * <ul>
 *   <li>{@code rows/insert/patch} use the service-role key, which bypasses row level security.
 *       Every caller MUST already be behind {@code SellerAuthInterceptor} and MUST filter by the
 *       authenticated seller's id itself.
 *   <li>{@link #rpcAsUser} runs a database function with the seller's own access token, for
 *       functions that identify the caller with {@code auth.uid()} (for example
 *       {@code deliver_order}).
 * </ul>
 *
 * Values placed in a filter must go through {@link #uuid} or {@link #enc}; never concatenate raw
 * request input into a query string.
 */
@Component
public class SellerDataClient {

  private static final Logger log = LoggerFactory.getLogger(SellerDataClient.class);
  private static final Pattern UUID_PATTERN =
      Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
  private static final Pattern FUNCTION_NAME = Pattern.compile("^[a-z_][a-z0-9_]*$");

  private final AppProperties props;
  private final ObjectMapper mapper;
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

  public SellerDataClient(AppProperties props, ObjectMapper mapper) {
    this.props = props;
    this.mapper = mapper;
  }

  /** Percent-encodes a value for use inside a PostgREST filter. */
  public static String enc(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }

  /** Returns the value if it is a UUID, otherwise rejects the request as not found. */
  public static String uuid(String value) {
    if (value == null || !UUID_PATTERN.matcher(value).matches()) {
      throw SellerException.notFound("Not found");
    }
    return UUID.fromString(value).toString();
  }

  public static boolean isUuid(String value) {
    return value != null && UUID_PATTERN.matcher(value).matches();
  }

  // ------------------------------------------------------------------ service-role operations

  public JsonNode rows(String table, String query) {
    return parse(send(serviceRequest(table + "?" + query).GET().build()).body());
  }

  /** First row or {@code null}. */
  public JsonNode firstRow(String table, String query) {
    JsonNode rows = rows(table, query + "&limit=1");
    return rows.isArray() && !rows.isEmpty() ? rows.get(0) : null;
  }

  /** Inserts and returns the inserted rows. */
  public JsonNode insert(String table, Object body) {
    return parse(
        send(serviceRequest(table)
                .header("Content-Type", "application/json")
                .header("Prefer", "return=representation")
                .POST(HttpRequest.BodyPublishers.ofString(toJson(body)))
                .build())
            .body());
  }

  /**
   * Updates the rows matching {@code filter} and returns them. An empty result means nothing
   * matched, which callers use for conditional ("only if still X") updates.
   */
  public JsonNode patch(String table, String filter, Object body) {
    return parse(
        send(serviceRequest(table + "?" + filter)
                .header("Content-Type", "application/json")
                .header("Prefer", "return=representation")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(toJson(body)))
                .build())
            .body());
  }

  /** Deletes the rows matching {@code filter} (used only to undo a half-finished write). */
  public void delete(String table, String filter) {
    send(serviceRequest(table + "?" + filter)
        .header("Prefer", "return=minimal")
        .DELETE()
        .build());
  }

  // ------------------------------------------------------------------ caller-token operations

  /**
   * Calls a database function as the signed-in seller, so {@code auth.uid()} and row level
   * security apply. A database exception raised by the function becomes a 400 with a generic
   * message; the raw database message is only logged.
   */
  public JsonNode rpcAsUser(String function, Object args, String accessToken) {
    if (!FUNCTION_NAME.matcher(function).matches()) {
      throw new IllegalArgumentException("Invalid function name");
    }
    if (accessToken == null || accessToken.isBlank()) {
      throw new SellerException(401, "UNAUTHORIZED", "Authentication required");
    }
    requireConfigured(props.getSupabase().getAnonKey());
    HttpRequest request =
        HttpRequest.newBuilder()
            .uri(URI.create(restBase() + "/rpc/" + function))
            .header("apikey", props.getSupabase().getAnonKey())
            .header("Authorization", "Bearer " + accessToken)
            .header("Content-Type", "application/json")
            .timeout(Duration.ofSeconds(15))
            .POST(HttpRequest.BodyPublishers.ofString(toJson(args)))
            .build();
    HttpResponse<String> res = sendRaw(request);
    if (res.statusCode() >= 300) {
      log.warn("RPC {} -> {} {}", function, res.statusCode(), res.body());
      if (res.statusCode() == 401) {
        throw new SellerException(401, "UNAUTHORIZED", "Authentication required");
      }
      throw new SellerException(400, "REQUEST_REJECTED", "The request could not be completed.");
    }
    return parse(res.body());
  }

  /**
   * Calls a database function with the service-role key, for functions only the backend may run
   * (for example {@code confirm_payment}). A database exception raised by the function becomes a
   * 409 {@code RPC_REJECTED}, so callers can tell "already processed" apart from an outage (502).
   */
  public JsonNode rpcAsService(String function, Object args) {
    if (!FUNCTION_NAME.matcher(function).matches()) {
      throw new IllegalArgumentException("Invalid function name");
    }
    HttpRequest request =
        serviceRequest("rpc/" + function)
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(toJson(args)))
            .build();
    HttpResponse<String> res = sendRaw(request);
    if (res.statusCode() >= 500 || res.statusCode() == 401 || res.statusCode() == 403
        || res.statusCode() == 404) {
      log.warn("Service RPC {} -> {} {}", function, res.statusCode(), res.body());
      throw new SellerException(502, "DATABASE_ERROR", "Database request failed.");
    }
    if (res.statusCode() >= 300) {
      log.info("Service RPC {} rejected -> {} {}", function, res.statusCode(), res.body());
      throw new SellerException(409, "RPC_REJECTED", "The request could not be completed.");
    }
    return parse(res.body());
  }

  // ------------------------------------------------------------------ internals

  private HttpRequest.Builder serviceRequest(String pathAndQuery) {
    String key = props.getSupabase().getServiceRoleKey();
    requireConfigured(key);
    return HttpRequest.newBuilder()
        .uri(URI.create(restBase() + "/" + pathAndQuery))
        .header("apikey", key)
        .header("Authorization", "Bearer " + key)
        .timeout(Duration.ofSeconds(15));
  }

  private void requireConfigured(String key) {
    String url = props.getSupabase().getUrl();
    if (url == null || url.isBlank() || key == null || key.isBlank()) {
      throw new SellerException(
          503, "NOT_CONFIGURED", "Seller storage is not configured on the server.");
    }
  }

  private String restBase() {
    return props.getSupabase().getUrl().replaceAll("/+$", "") + "/rest/v1";
  }

  private HttpResponse<String> send(HttpRequest request) {
    HttpResponse<String> res = sendRaw(request);
    if (res.statusCode() >= 300) {
      log.warn("PostgREST {} {} -> {} {}", request.method(), request.uri().getPath(),
          res.statusCode(), res.body());
      throw new SellerException(502, "DATABASE_ERROR", "Database request failed.");
    }
    return res;
  }

  private HttpResponse<String> sendRaw(HttpRequest request) {
    try {
      return http.send(request, HttpResponse.BodyHandlers.ofString());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new SellerException(502, "DATABASE_ERROR", "Database request interrupted.");
    } catch (Exception e) {
      log.warn("PostgREST request failed: {}", e.toString());
      throw new SellerException(502, "DATABASE_ERROR", "Database is unreachable.");
    }
  }

  private JsonNode parse(String body) {
    try {
      return body == null || body.isBlank() ? mapper.createArrayNode() : mapper.readTree(body);
    } catch (Exception e) {
      throw new SellerException(502, "DATABASE_ERROR", "Unexpected database response.");
    }
  }

  private String toJson(Object body) {
    try {
      return mapper.writeValueAsString(body);
    } catch (Exception e) {
      throw SellerException.serverError("Could not serialize request.");
    }
  }
}
