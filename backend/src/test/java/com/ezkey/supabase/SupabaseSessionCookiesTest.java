package com.ezkey.supabase;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class SupabaseSessionCookiesTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final String KEY = "sb-abcd1234-auth-token";
  private static final String JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.c2lnbmF0dXJl";
  private static final String SESSION_JSON =
      "{\"access_token\":\"" + JWT + "\",\"refresh_token\":\"r\",\"token_type\":\"bearer\"}";

  private static String base64Cookie(String json) {
    return "base64-"
        + Base64.getUrlEncoder().withoutPadding()
            .encodeToString(json.getBytes(StandardCharsets.UTF_8));
  }

  @Test
  void storageKeyMatchesSupabaseJsDefault() {
    assertThat(SupabaseSessionCookies.storageKeyFor("https://abcd1234.supabase.co"))
        .isEqualTo("sb-abcd1234-auth-token");
    assertThat(SupabaseSessionCookies.storageKeyFor("http://127.0.0.1:54321"))
        .isEqualTo("sb-127-auth-token");
    assertThat(SupabaseSessionCookies.storageKeyFor("")).isNull();
  }

  @Test
  void readsSingleBase64Cookie() {
    String header = "theme=dark; " + KEY + "=" + base64Cookie(SESSION_JSON);
    assertThat(SupabaseSessionCookies.extractAccessToken(header, KEY, MAPPER)).isEqualTo(JWT);
  }

  @Test
  void joinsChunkedCookiesInOrder() {
    String value = base64Cookie(SESSION_JSON);
    int cut = value.length() / 2;
    // Chunks deliberately sent out of order.
    String header =
        KEY + ".1=" + value.substring(cut) + "; other=1; " + KEY + ".0=" + value.substring(0, cut);
    assertThat(SupabaseSessionCookies.extractAccessToken(header, KEY, MAPPER)).isEqualTo(JWT);
  }

  @Test
  void readsLegacyUrlEncodedJsonAndArrayFormats() {
    String json = URLEncoder.encode(SESSION_JSON, StandardCharsets.UTF_8);
    assertThat(SupabaseSessionCookies.extractAccessToken(KEY + "=" + json, KEY, MAPPER))
        .isEqualTo(JWT);

    String array = URLEncoder.encode("[\"" + JWT + "\",\"refresh\"]", StandardCharsets.UTF_8);
    assertThat(SupabaseSessionCookies.extractAccessToken(KEY + "=" + array, KEY, MAPPER))
        .isEqualTo(JWT);
  }

  @Test
  void fallsBackToAnySupabaseAuthCookieWhenProjectRefDiffers() {
    String header = "sb-otherref-auth-token=" + base64Cookie(SESSION_JSON);
    assertThat(SupabaseSessionCookies.extractAccessToken(header, KEY, MAPPER)).isEqualTo(JWT);
  }

  @Test
  void ignoresNonSupabaseCookiesEvenIfTheyHoldAJwt() {
    // The old code tried every JWT-looking cookie, including the admin session cookie.
    String header = "ezkey_admin_at=" + JWT + "; random=" + JWT;
    assertThat(SupabaseSessionCookies.extractAccessToken(header, KEY, MAPPER)).isNull();
  }

  @Test
  void ignoresPkceCodeVerifierCookie() {
    String header = KEY + "-code-verifier=" + base64Cookie("\"verifier\"");
    assertThat(SupabaseSessionCookies.extractAccessToken(header, KEY, MAPPER)).isNull();
  }

  @Test
  void returnsNullForGarbage() {
    assertThat(SupabaseSessionCookies.extractAccessToken(null, KEY, MAPPER)).isNull();
    assertThat(SupabaseSessionCookies.extractAccessToken(KEY + "=base64-%%%", KEY, MAPPER))
        .isNull();
    assertThat(SupabaseSessionCookies.extractAccessToken(KEY + "=" + base64Cookie("{}"), KEY,
        MAPPER)).isNull();
    assertThat(SupabaseSessionCookies.extractAccessToken(KEY + "=not-a-jwt", KEY, MAPPER))
        .isNull();
  }
}
