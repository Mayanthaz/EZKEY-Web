package com.ezkey.seller.error;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ezkey.seller.dto.AddKeysRequest;
import com.ezkey.seller.dto.CreateListingRequest;
import com.ezkey.seller.dto.SellerSettingsRequest;
import com.ezkey.seller.dto.UpdateListingRequest;
import com.ezkey.seller.security.RateLimitedException;
import jakarta.validation.Valid;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Checks the request objects and {@link SellerExceptionHandler} together: the error JSON must match
 * what the Next.js routes returned (zod {@code flatten().fieldErrors} for validation).
 */
class SellerValidationMvcTest {

  /** Lives in com.ezkey.seller.* so the seller exception handler applies to it. */
  @RestController
  static class EchoController {
    @PostMapping("/listing")
    Map<String, Object> listing(@Valid @RequestBody CreateListingRequest body) {
      return Map.of(
          "title", body.title(),
          "region", body.region(),
          "keys", body.initialKeys() == null ? "none" : body.initialKeys());
    }

    @PostMapping("/listing-update")
    Map<String, Object> update(@Valid @RequestBody UpdateListingRequest body) {
      return Map.of("original_price_provided", body.isOriginalPriceProvided());
    }

    @PostMapping("/keys")
    Map<String, Object> keys(@Valid @RequestBody AddKeysRequest body) {
      return Map.of("keys", body.keys());
    }

    @PostMapping("/settings")
    Map<String, Object> settings(@Valid @RequestBody SellerSettingsRequest body) {
      return Map.of("ok", true);
    }

    @PostMapping("/limited")
    Map<String, Object> limited() {
      throw new RateLimitedException(42);
    }

    @PostMapping("/boom")
    Map<String, Object> boom() {
      throw new IllegalStateException("password=hunter2");
    }
  }

  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(new EchoController())
          .setControllerAdvice(new SellerExceptionHandler())
          .build();

  private org.springframework.test.web.servlet.ResultActions postJson(String path, String json)
      throws Exception {
    return mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(json));
  }

  @Test
  void validListingIsTrimmedAndDefaulted() throws Exception {
    postJson("/listing", """
        {"title":"  Elden Ring  ","description":"A long enough description","price":59.99,
         "category_slug":"rpg","platform":"steam","delivery_type":"instant",
         "images":["/uploads/listings/a.png"],"initial_keys":["  AAAA-BBBB  "]}""")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.title").value("Elden Ring"))
        .andExpect(jsonPath("$.region").value("global"))
        .andExpect(jsonPath("$.keys[0]").value("AAAA-BBBB"));
  }

  @Test
  void invalidListingReturnsZodStyleFieldErrors() throws Exception {
    postJson("/listing", """
        {"title":"  ab ","description":"short","price":0,"category_slug":"",
         "platform":"steam","delivery_type":"teleport","images":[],"initial_keys":["x"]}""")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").value("Validation failed"))
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
        .andExpect(jsonPath("$.details.title[0]").value("Title must be at least 3 characters"))
        .andExpect(jsonPath("$.details.description[0]")
            .value("Description must be at least 10 characters"))
        .andExpect(jsonPath("$.details.price[0]").value("Price must be greater than $0.00"))
        .andExpect(jsonPath("$.details.category_slug[0]").value("Please select a category"))
        .andExpect(jsonPath("$.details.delivery_type[0]").value("Invalid option"))
        .andExpect(jsonPath("$.details.images[0]").value("At least one product image is required"))
        .andExpect(jsonPath("$.details.initial_keys[0]").value("License key is too short"));
  }

  @Test
  void wrongTypeIsAFieldError() throws Exception {
    postJson("/listing", "{\"price\":\"abc\"}")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
        .andExpect(jsonPath("$.details.price[0]").value("Invalid value"));
  }

  @Test
  void malformedJsonIs400() throws Exception {
    postJson("/listing", "{not json")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("BAD_REQUEST"));
  }

  @Test
  void updateTracksExplicitNullOriginalPrice() throws Exception {
    postJson("/listing-update", "{\"original_price\":null}")
        .andExpect(jsonPath("$.original_price_provided").value(true));
    postJson("/listing-update", "{\"title\":\"New title\"}")
        .andExpect(jsonPath("$.original_price_provided").value(false));
  }

  @Test
  void keysAreTrimmedAndBounded() throws Exception {
    postJson("/keys", "{\"keys\":[\"  KEY-1  \"]}")
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.keys[0]").value("KEY-1"));
    postJson("/keys", "{\"keys\":[]}")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.keys[0]").value("Enter at least one license key"));
    String tooMany = "{\"keys\":[" + "\"KEY-1\",".repeat(1000) + "\"KEY-1\"]}";
    postJson("/keys", tooMany).andExpect(status().isBadRequest());
  }

  @Test
  void settingsEmailRulesMatchZod() throws Exception {
    String base = "\"business_name\":\"Store\",\"payout_method\":\"bank_transfer\"";
    postJson("/settings", "{" + base + ",\"business_email\":\"a@b.co\",\"paypal_email\":\"\"}")
        .andExpect(status().isOk());
    postJson("/settings", "{" + base + ",\"business_email\":\"not-an-email\"}")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.business_email[0]").value("Enter a valid business email"));
    postJson("/settings", "{" + base + ",\"business_email\":\"a@b.co\",\"paypal_email\":\"x@\"}")
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.details.paypal_email").exists());
  }

  @Test
  void rateLimitHasRetryAfter() throws Exception {
    postJson("/limited", "{}")
        .andExpect(status().isTooManyRequests())
        .andExpect(header().string("Retry-After", "42"))
        .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
  }

  @Test
  void unexpectedErrorsDoNotLeakDetails() throws Exception {
    String body = postJson("/boom", "{}")
        .andExpect(status().isInternalServerError())
        .andExpect(jsonPath("$.code").value("SERVER_ERROR"))
        .andReturn().getResponse().getContentAsString();
    assertThat(body).doesNotContain("hunter2");
  }

  @Test
  void fieldNamesAreConvertedLikeZod() {
    assertThat(SellerExceptionHandler.topLevelField("initialKeys[2]")).isEqualTo("initial_keys");
    assertThat(SellerExceptionHandler.topLevelField("originalPrice")).isEqualTo("original_price");
    assertThat(SellerExceptionHandler.topLevelField("title")).isEqualTo("title");
  }
}
