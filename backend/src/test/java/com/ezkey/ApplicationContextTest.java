package com.ezkey;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ezkey.seller.auth.SellerAuthInterceptor;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/** Starts the whole application, so bean wiring mistakes fail the build. */
@SpringBootTest
@AutoConfigureMockMvc
class ApplicationContextTest {

  @Autowired private MockMvc mvc;
  @Autowired private SellerAuthInterceptor sellerAuthInterceptor;

  @Test
  void contextLoads() {
    assertThat(sellerAuthInterceptor).isNotNull();
  }

  @Test
  void sellerRoutesRequireAuthentication() throws Exception {
    mvc.perform(get("/api/seller/stats"))
        .andExpect(status().isUnauthorized())
        .andExpect(content().json(
            "{\"error\":\"Authentication required\",\"code\":\"UNAUTHORIZED\"}", true));
  }

  @Test
  void crossSiteWritesAreBlocked() throws Exception {
    mvc.perform(post("/api/seller/payouts")
            .header("Sec-Fetch-Site", "cross-site")
            .header("Origin", "https://evil.example"))
        .andExpect(status().isForbidden());
  }
}
