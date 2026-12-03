package com.ezkey.seller.auth;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.supabase.SupabaseClient;
import com.ezkey.supabase.SupabaseSessionCookies;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

/**
 * Port of {@code requireSellerAuth()} from {@code lib/seller/auth.ts}, with the two-stage
 * verification rule: seller access requires {@code profiles.role} {@code seller}/{@code admin}, or
 * a latest verification with {@code application_status = 'verified'} (set only by an admin).
 *
 * <p>Added (security): accounts with {@code profiles.status} {@code suspended} or {@code banned}
 * are refused.
 *
 * <p>Removed on purpose (security): the old shortcuts that also accepted the Didit status
 * {@code "Approved"} or {@code profiles.is_verified} on their own. Didit approval now only means
 * "waiting for admin review".
 *
 * <p>Successful checks are cached for 30 seconds per access token (never past the token's expiry),
 * so a role change by an admin takes effect within 30 seconds.
 */
@Service
public class SellerAuthService {

  static final long CACHE_MILLIS = Duration.ofSeconds(30).toMillis();
  private static final int MAX_CACHE_ENTRIES = 2_000;

  public enum Outcome {
    OK,
    UNAUTHENTICATED,
    FORBIDDEN
  }

  public record Result(Outcome outcome, SellerUser user) {
    static Result of(Outcome outcome) {
      return new Result(outcome, null);
    }
  }

  private record Cached(SellerUser user, long expiresAt) {}

  private final AppProperties props;
  private final SupabaseClient supabase;
  private final SellerDataClient data;
  private final ObjectMapper mapper;
  private final Map<String, Cached> cache = new ConcurrentHashMap<>();

  public SellerAuthService(
      AppProperties props, SupabaseClient supabase, SellerDataClient data, ObjectMapper mapper) {
    this.props = props;
    this.supabase = supabase;
    this.data = data;
    this.mapper = mapper;
  }

  /**
   * Checks the caller. Database failures throw (the interceptor answers 500); a missing or invalid
   * session is {@link Outcome#UNAUTHENTICATED}, a user without seller access
   * {@link Outcome#FORBIDDEN}.
   */
  public Result authenticate(String authorizationHeader, String cookieHeader) {
    String token = accessToken(authorizationHeader, cookieHeader);
    if (token == null) {
      return Result.of(Outcome.UNAUTHENTICATED);
    }

    long now = System.currentTimeMillis();
    String cacheKey = sha256(token);
    Cached cached = cache.get(cacheKey);
    if (cached != null && cached.expiresAt() > now) {
      return new Result(Outcome.OK, cached.user());
    }
    cache.remove(cacheKey);

    SupabaseClient.SupabaseUser user = supabase.getUserFromAuthorization("Bearer " + token);
    if (user == null || !SellerDataClient.isUuid(user.id())) {
      return Result.of(Outcome.UNAUTHENTICATED);
    }
    String userId = SellerDataClient.uuid(user.id());

    // select=* so this keeps working whether or not migration 007 (profiles.status) is applied.
    JsonNode profile = data.firstRow("profiles", "select=*&id=eq." + userId);
    JsonNode verification =
        data.firstRow(
            "seller_verifications",
            "select=application_status&user_id=eq." + userId + "&order=created_at.desc");

    String role = text(profile, "role");
    String applicationStatus = text(verification, "application_status");
    if (isBlocked(text(profile, "status")) || !isSellerAllowed(role, applicationStatus)) {
      return Result.of(Outcome.FORBIDDEN);
    }

    SellerUser seller =
        new SellerUser(
            userId,
            user.email(),
            role != null && !role.isBlank() ? role : "seller",
            usernameFor(text(profile, "username"), user.email()),
            token);

    long expiresAt = Math.min(now + CACHE_MILLIS, tokenExpiryMillis(token, now + CACHE_MILLIS));
    if (cache.size() > MAX_CACHE_ENTRIES) {
      cache.entrySet().removeIf(e -> e.getValue().expiresAt() <= now);
    }
    cache.put(cacheKey, new Cached(seller, expiresAt));
    return new Result(Outcome.OK, seller);
  }

  /** Drops cached checks for a user, for example right after their role or verification changed. */
  public void evictUser(String userId) {
    cache.entrySet().removeIf(e -> e.getValue().user().id().equals(userId));
  }

  /** The two-stage rule: only an admin-approved seller (or an admin) passes. */
  public static boolean isSellerAllowed(String role, String applicationStatus) {
    return "seller".equals(role) || "admin".equals(role) || "verified".equals(applicationStatus);
  }

  /** A suspended or banned account never gets seller access, whatever its role. */
  public static boolean isBlocked(String accountStatus) {
    return "suspended".equals(accountStatus) || "banned".equals(accountStatus);
  }

  /** Same fallback as the TypeScript: username, else the e-mail's local part, else "seller". */
  static String usernameFor(String username, String email) {
    if (username != null && !username.isBlank()) {
      return username;
    }
    if (email != null && email.contains("@") && email.indexOf('@') > 0) {
      return email.substring(0, email.indexOf('@'));
    }
    return "seller";
  }

  private String accessToken(String authorizationHeader, String cookieHeader) {
    if (authorizationHeader != null && authorizationHeader.startsWith("Bearer ")) {
      String bearer = authorizationHeader.substring(7).trim();
      if (!bearer.isEmpty()) {
        return bearer;
      }
    }
    return SupabaseSessionCookies.extractAccessToken(
        cookieHeader, SupabaseSessionCookies.storageKeyFor(props.getSupabase().getUrl()), mapper);
  }

  /** Reads {@code exp} from the JWT payload, only to stop caching past expiry. Not a verification. */
  private long tokenExpiryMillis(String token, long fallback) {
    try {
      String payload = token.split("\\.")[1];
      JsonNode claims = mapper.readTree(Base64.getUrlDecoder().decode(payload));
      long exp = claims.path("exp").asLong(0);
      return exp > 0 ? exp * 1000 : fallback;
    } catch (Exception e) {
      return fallback;
    }
  }

  private static String text(JsonNode node, String field) {
    if (node == null) {
      return null;
    }
    JsonNode value = node.get(field);
    return value == null || value.isNull() ? null : value.asText();
  }

  private static String sha256(String value) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
