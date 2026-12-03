package com.ezkey.seller.security;

import com.ezkey.config.AppProperties;
import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Blocks cross-site request forgery on state-changing seller requests without needing any change
 * in the frontend (the seller pages send plain {@code fetch} calls with no custom header).
 *
 * <p>Same approach as Go's {@code http.CrossOriginProtection}, using headers browsers always send:
 *
 * <ol>
 *   <li>{@code Sec-Fetch-Site: same-origin} or {@code none} → allowed.
 *   <li>Otherwise, if an {@code Origin} header is present it must be one of the trusted origins
 *       ({@code BACKEND_CORS_ORIGINS} plus {@code NEXT_PUBLIC_SITE_URL}).
 *   <li>No {@code Sec-Fetch-Site} and no {@code Origin} → not a browser request (Postman, curl,
 *       server-to-server), which cannot carry a victim's cookies → allowed.
 * </ol>
 *
 * Requests reach the backend through the Next.js rewrite, which forwards these browser headers.
 */
@Component
public class CrossSiteRequestGuard {

  private final AppProperties props;

  public CrossSiteRequestGuard(AppProperties props) {
    this.props = props;
  }

  public boolean isAllowed(HttpServletRequest request) {
    return isAllowed(request.getHeader("Sec-Fetch-Site"), request.getHeader("Origin"));
  }

  boolean isAllowed(String secFetchSite, String origin) {
    if (secFetchSite != null) {
      String site = secFetchSite.trim().toLowerCase(Locale.ROOT);
      if (site.equals("same-origin") || site.equals("none")) {
        return true;
      }
      return origin != null && trustedOrigins().contains(normalize(origin));
    }
    if (origin == null || origin.isBlank()) {
      return true;
    }
    return trustedOrigins().contains(normalize(origin));
  }

  private Set<String> trustedOrigins() {
    Set<String> origins = new LinkedHashSet<>();
    props.getCors().allowedOriginsList().forEach(o -> origins.add(normalize(o)));
    String siteUrl = props.getSiteUrl();
    if (siteUrl != null && !siteUrl.isBlank()) {
      origins.add(normalize(siteUrl));
    }
    return origins;
  }

  private static String normalize(String origin) {
    return origin.trim().replaceAll("/+$", "").toLowerCase(Locale.ROOT);
  }
}
