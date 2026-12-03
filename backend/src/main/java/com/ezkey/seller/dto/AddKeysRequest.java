package com.ezkey.seller.dto;

import static com.ezkey.seller.dto.SellerValidation.*;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * Port of {@code addKeysSchema} (POST /api/seller/listings/{id}/keys). The listing id comes from
 * the URL path, never from the body.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record AddKeysRequest(
    @NotNull(message = REQUIRED)
        @Size(min = 1, message = "Enter at least one license key")
        @Size(max = MAX_KEYS_PER_REQUEST, message = "Too many keys in one request") // bound
        List<
                @NotNull(message = REQUIRED)
                @Size(min = 3, message = "Key must have at least 3 characters")
                @Size(max = MAX_KEY_LENGTH, message = "Key is too long") // bound
                String>
            keys) {

  public AddKeysRequest {
    keys = trimAll(keys);
  }
}
