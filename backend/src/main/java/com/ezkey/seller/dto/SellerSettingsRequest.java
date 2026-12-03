package com.ezkey.seller.dto;

import static com.ezkey.seller.dto.SellerValidation.*;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Port of {@code sellerSettingsSchema} (PUT /api/seller/settings). */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record SellerSettingsRequest(
    @NotNull(message = REQUIRED)
        @Size(min = 2, message = "Store name must be at least 2 characters")
        @Size(max = 100, message = "Must not exceed 100 characters")
        String businessName,
    @NotNull(message = REQUIRED)
        @Pattern(regexp = EMAIL, message = "Enter a valid business email")
        @Size(max = 254, message = "Enter a valid business email") // bound
        String businessEmail,
    @Size(max = 1000, message = "Must not exceed 1000 characters") String bio,
    @NotNull(message = REQUIRED) @Pattern(regexp = PAYOUT_METHODS, message = INVALID_OPTION)
        String payoutMethod,
    @Pattern(regexp = EMAIL_OR_EMPTY, message = "Invalid email address")
        @Size(max = 254, message = "Invalid email address") // bound
        String paypalEmail,
    @Size(max = 200, message = "Must not exceed 200 characters") String bankAccountInfo) {

  public SellerSettingsRequest {
    businessName = trim(businessName);
    businessEmail = trim(businessEmail);
    bio = trim(bio);
    paypalEmail = trim(paypalEmail);
    bankAccountInfo = trim(bankAccountInfo);
  }
}
