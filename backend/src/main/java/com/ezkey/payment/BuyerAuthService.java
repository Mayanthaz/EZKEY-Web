package com.ezkey.payment;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.auth.SellerAuthService;
import com.ezkey.seller.data.Rows;
import com.ezkey.seller.data.SellerDataClient;
import com.ezkey.seller.error.SellerException;
import com.ezkey.supabase.SupabaseClient;
import com.ezkey.supabase.SupabaseSessionCookies;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;

/**
 * Identifies the buyer behind a checkout request. The Supabase access token comes from the
 * {@code Authorization: Bearer} header or the Supabase session cookie and is verified with Supabase
 * Auth on every call (checkout calls are rate limited, so no cache is needed). Suspended or banned
 * accounts cannot buy.
 */
@Service
public class BuyerAuthService {

  /** The signed-in buyer. {@code accessToken} is used to call {@code place_order} as them. */
  public record Buyer(String id, String email, String accessToken, JsonNode profile) {}

  private final AppProperties props;
  private final SupabaseClient supabase;
  private final SellerDataClient data;
  private final ObjectMapper mapper;

  public BuyerAuthService(
      AppProperties props, SupabaseClient supabase, SellerDataClient data, ObjectMapper mapper) {
    this.props = props;
    this.supabase = supabase;
    this.data = data;
    this.mapper = mapper;
  }

  public Buyer require(HttpServletRequest request) {
    String token = accessToken(request.getHeader("Authorization"), request.getHeader("Cookie"));
    if (token == null) {
      throw new SellerException(401, "UNAUTHORIZED", "Authentication required");
    }
    SupabaseClient.SupabaseUser user = supabase.getUserFromAuthorization("Bearer " + token);
    if (user == null || !SellerDataClient.isUuid(user.id())) {
      throw new SellerException(401, "UNAUTHORIZED", "Authentication required");
    }
    String userId = SellerDataClient.uuid(user.id());
    JsonNode profile = data.firstRow("profiles", "select=*&id=eq." + userId);
    if (profile == null) {
      throw new SellerException(403, "FORBIDDEN", "Your account profile is missing.");
    }
    if (SellerAuthService.isBlocked(Rows.text(profile, "status"))) {
      throw new SellerException(403, "FORBIDDEN", "Your account cannot make purchases.");
    }
    return new Buyer(userId, user.email(), token, profile);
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
}
