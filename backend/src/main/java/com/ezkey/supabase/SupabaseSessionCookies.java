package com.ezkey.supabase;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads the session cookie written by {@code @supabase/ssr} (the Next.js app's auth library).
 *
 * <p>Format written by {@code @supabase/ssr} 0.5+ (cookieEncoding {@code base64url}, the default):
 *
 * <ul>
 *   <li>Cookie name is the storage key {@code sb-<project-ref>-auth-token}. Long values are split
 *       into {@code sb-<ref>-auth-token.0}, {@code .1}, ... which must be joined in order.
 *   <li>The joined value is {@code "base64-" + base64url(JSON session)}; the JSON object carries
 *       {@code access_token}.
 * </ul>
 *
 * Older formats are also accepted: a plain (URL-encoded) JSON session object, or a JSON array whose
 * first element is the access token. Only cookies named like a Supabase auth cookie are read.
 */
public final class SupabaseSessionCookies {

  private static final String BASE64_PREFIX = "base64-";
  private static final int MAX_CHUNKS = 32;
  private static final Pattern AUTH_COOKIE =
      Pattern.compile("^(sb-[A-Za-z0-9_-]+-auth-token)(?:\\.(\\d+))?$");

  private SupabaseSessionCookies() {}

  /**
   * Same default storage key supabase-js uses: {@code sb-<first label of the URL host>-auth-token}.
   */
  public static String storageKeyFor(String supabaseUrl) {
    if (supabaseUrl == null || supabaseUrl.isBlank()) {
      return null;
    }
    try {
      String host = URI.create(supabaseUrl.trim()).getHost();
      if (host == null || host.isBlank()) {
        return null;
      }
      return "sb-" + host.split("\\.")[0] + "-auth-token";
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  /**
   * Returns the access token from the Supabase session cookie, or {@code null} when there is no
   * readable session. Never throws.
   */
  public static String extractAccessToken(
      String cookieHeader, String storageKey, ObjectMapper mapper) {
    if (cookieHeader == null || cookieHeader.isBlank()) {
      return null;
    }
    Map<String, String> cookies = parseCookieHeader(cookieHeader);

    // Prefer the exact storage key for the configured project, then any other Supabase auth cookie
    // (covers a custom storage key or a project URL that differs from the cookie's project ref).
    Set<String> baseNames = new LinkedHashSet<>();
    if (storageKey != null) {
      baseNames.add(storageKey);
    }
    for (String name : cookies.keySet()) {
      Matcher m = AUTH_COOKIE.matcher(name);
      if (m.matches()) {
        baseNames.add(m.group(1));
      }
    }

    for (String base : baseNames) {
      String raw = assemble(cookies, base);
      if (raw == null) {
        continue;
      }
      String token = accessTokenFromCookieValue(raw, mapper);
      if (token != null) {
        return token;
      }
    }
    return null;
  }

  /** Joins a single cookie or its numbered chunks ({@code name.0}, {@code name.1}, ...). */
  static String assemble(Map<String, String> cookies, String baseName) {
    String single = cookies.get(baseName);
    if (single != null && !single.isEmpty()) {
      return single;
    }
    StringBuilder joined = new StringBuilder();
    for (int i = 0; i < MAX_CHUNKS; i++) {
      String chunk = cookies.get(baseName + "." + i);
      if (chunk == null) {
        break;
      }
      joined.append(chunk);
    }
    return joined.length() == 0 ? null : joined.toString();
  }

  static String accessTokenFromCookieValue(String rawValue, ObjectMapper mapper) {
    try {
      String value = stripQuotes(urlDecode(rawValue));
      if (value.startsWith(BASE64_PREFIX)) {
        byte[] decoded = Base64.getUrlDecoder().decode(value.substring(BASE64_PREFIX.length()));
        value = new String(decoded, StandardCharsets.UTF_8);
      }
      value = value.trim();
      if (value.startsWith("{")) {
        JsonNode session = mapper.readTree(value);
        return jwtOrNull(session.path("access_token").asText(null));
      }
      if (value.startsWith("[")) {
        JsonNode arr = mapper.readTree(value);
        return arr.isArray() && !arr.isEmpty() ? jwtOrNull(arr.get(0).asText(null)) : null;
      }
      return jwtOrNull(value);
    } catch (Exception e) {
      return null;
    }
  }

  static Map<String, String> parseCookieHeader(String header) {
    Map<String, String> cookies = new LinkedHashMap<>();
    for (String part : header.split(";")) {
      int eq = part.indexOf('=');
      if (eq <= 0) {
        continue;
      }
      String name = part.substring(0, eq).trim();
      String value = part.substring(eq + 1).trim();
      // Browsers send the most specific cookie first; keep the first occurrence of a name.
      cookies.putIfAbsent(name, value);
    }
    return cookies;
  }

  private static String urlDecode(String value) {
    if (value.indexOf('%') < 0) {
      return value;
    }
    // Keep literal '+' (URLDecoder would turn it into a space).
    return URLDecoder.decode(value.replace("+", "%2B"), StandardCharsets.UTF_8);
  }

  private static String stripQuotes(String value) {
    String v = value.trim();
    if (v.length() >= 2 && v.startsWith("\"") && v.endsWith("\"")) {
      return v.substring(1, v.length() - 1);
    }
    return v;
  }

  private static String jwtOrNull(String token) {
    if (token == null) {
      return null;
    }
    String t = token.trim();
    String[] parts = t.split("\\.", -1);
    if (parts.length != 3 || parts[0].isEmpty() || parts[1].isEmpty() || parts[2].isEmpty()) {
      return null;
    }
    return t;
  }
}
