package com.ezkey.seller.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.security.CrossSiteRequestGuard;
import com.ezkey.seller.security.SellerRateLimiter;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class SellerAuthInterceptorTest {

  private static final SellerUser SELLER =
      new SellerUser("11111111-1111-1111-1111-111111111111", "s@x.io", "seller", "s", "tok");

  private final SellerAuthService auth = mock(SellerAuthService.class);
  private final SellerRateLimiter limiter = new SellerRateLimiter();
  private final SellerAuthInterceptor interceptor;

  SellerAuthInterceptorTest() {
    AppProperties props = new AppProperties();
    props.getCors().setAllowedOrigins("http://localhost:3000");
    interceptor = new SellerAuthInterceptor(auth, new CrossSiteRequestGuard(props), limiter);
  }

  private MockHttpServletResponse run(MockHttpServletRequest request, boolean expectedPass)
      throws Exception {
    MockHttpServletResponse response = new MockHttpServletResponse();
    assertThat(interceptor.preHandle(request, response, new Object())).isEqualTo(expectedPass);
    return response;
  }

  @Test
  void unauthenticatedGetsTheSame401AsTheTypeScriptRoute() throws Exception {
    when(auth.authenticate(any(), any()))
        .thenReturn(new SellerAuthService.Result(SellerAuthService.Outcome.UNAUTHENTICATED, null));
    MockHttpServletResponse res = run(new MockHttpServletRequest("GET", "/api/seller/stats"), false);
    assertThat(res.getStatus()).isEqualTo(401);
    assertThat(res.getContentAsString())
        .isEqualTo("{\"error\":\"Authentication required\",\"code\":\"UNAUTHORIZED\"}");
  }

  @Test
  void nonSellerGetsTheSame403AsTheTypeScriptRoute() throws Exception {
    when(auth.authenticate(any(), any()))
        .thenReturn(new SellerAuthService.Result(SellerAuthService.Outcome.FORBIDDEN, null));
    MockHttpServletResponse res = run(new MockHttpServletRequest("GET", "/api/seller/stats"), false);
    assertThat(res.getStatus()).isEqualTo(403);
    assertThat(res.getContentAsString())
        .isEqualTo("{\"error\":\"Seller access required. Please complete seller verification.\","
            + "\"code\":\"FORBIDDEN\"}");
  }

  @Test
  void authFailureIs500WithoutDetails() throws Exception {
    when(auth.authenticate(any(), any())).thenThrow(new RuntimeException("db down: secret"));
    MockHttpServletResponse res = run(new MockHttpServletRequest("GET", "/api/seller/stats"), false);
    assertThat(res.getStatus()).isEqualTo(500);
    assertThat(res.getContentAsString()).doesNotContain("secret");
  }

  @Test
  void crossSitePostIsBlockedBeforeAuth() throws Exception {
    MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/seller/payouts");
    req.addHeader("Sec-Fetch-Site", "cross-site");
    req.addHeader("Origin", "https://evil.example");
    MockHttpServletResponse res = run(req, false);
    assertThat(res.getStatus()).isEqualTo(403);
    verify(auth, never()).authenticate(any(), any());
  }

  @Test
  void sellerPassesAndIsAvailableToControllers() throws Exception {
    when(auth.authenticate(any(), any()))
        .thenReturn(new SellerAuthService.Result(SellerAuthService.Outcome.OK, SELLER));
    MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/seller/listings");
    req.addHeader("Sec-Fetch-Site", "same-origin");
    MockHttpServletResponse res = run(req, true);
    assertThat(req.getAttribute(SellerAuthInterceptor.ATTR_SELLER)).isEqualTo(SELLER);
    assertThat(res.getHeader("Cache-Control")).isEqualTo("no-store");
  }

  @Test
  void generalRateLimitApplies() throws Exception {
    when(auth.authenticate(any(), any()))
        .thenReturn(new SellerAuthService.Result(SellerAuthService.Outcome.OK, SELLER));
    for (int i = 0; i < 120; i++) {
      run(new MockHttpServletRequest("GET", "/api/seller/stats"), true);
    }
    MockHttpServletResponse res = run(new MockHttpServletRequest("GET", "/api/seller/stats"), false);
    assertThat(res.getStatus()).isEqualTo(429);
    assertThat(res.getHeader("Retry-After")).isNotNull();
  }

  @Test
  void accessRuleIsTwoStage() {
    assertThat(SellerAuthService.isSellerAllowed("seller", null)).isTrue();
    // Admins live in public.admins now; profiles.role is only buyer or seller.
    assertThat(SellerAuthService.isSellerAllowed("admin", null)).isFalse();
    assertThat(SellerAuthService.isSellerAllowed("buyer", "verified")).isTrue();
    // Didit approval alone ("submitted", waiting for admin) is not enough any more.
    assertThat(SellerAuthService.isSellerAllowed("buyer", "submitted")).isFalse();
    assertThat(SellerAuthService.isSellerAllowed("buyer", "pending")).isFalse();
    assertThat(SellerAuthService.isSellerAllowed(null, null)).isFalse();
  }

  @Test
  void usernameFallbackMatchesTypeScript() {
    assertThat(SellerAuthService.usernameFor("keymaster", "a@b.c")).isEqualTo("keymaster");
    assertThat(SellerAuthService.usernameFor(null, "alice@b.c")).isEqualTo("alice");
    assertThat(SellerAuthService.usernameFor("", null)).isEqualTo("seller");
  }
}
