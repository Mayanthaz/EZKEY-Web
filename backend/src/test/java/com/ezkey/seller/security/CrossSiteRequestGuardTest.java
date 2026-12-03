package com.ezkey.seller.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.ezkey.config.AppProperties;
import org.junit.jupiter.api.Test;

class CrossSiteRequestGuardTest {

  private final CrossSiteRequestGuard guard;

  CrossSiteRequestGuardTest() {
    AppProperties props = new AppProperties();
    props.getCors().setAllowedOrigins("http://localhost:3000");
    props.setSiteUrl("https://ezkey.example/");
    guard = new CrossSiteRequestGuard(props);
  }

  @Test
  void allowsSameOriginBrowserRequests() {
    assertThat(guard.isAllowed("same-origin", "https://ezkey.example")).isTrue();
    assertThat(guard.isAllowed("none", null)).isTrue();
  }

  @Test
  void allowsTrustedOriginsOnly() {
    assertThat(guard.isAllowed("same-site", "http://localhost:3000")).isTrue();
    assertThat(guard.isAllowed(null, "https://ezkey.example")).isTrue();
    assertThat(guard.isAllowed("cross-site", "https://evil.example")).isFalse();
    assertThat(guard.isAllowed(null, "https://evil.example")).isFalse();
    assertThat(guard.isAllowed("cross-site", null)).isFalse();
  }

  @Test
  void allowsNonBrowserClients() {
    assertThat(guard.isAllowed(null, null)).isTrue();
  }
}
