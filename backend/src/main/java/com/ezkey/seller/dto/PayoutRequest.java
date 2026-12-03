package com.ezkey.seller.dto;

import static com.ezkey.seller.dto.SellerValidation.*;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/** Port of {@code payoutRequestSchema} (POST /api/seller/payouts). */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record PayoutRequest(
    @NotNull(message = REQUIRED)
        @DecimalMin(value = "10", message = "Minimum payout request is $10.00")
        BigDecimal amount,
    @NotNull(message = REQUIRED) @Pattern(regexp = PAYOUT_METHODS, message = INVALID_OPTION)
        String method,
    @NotNull(message = REQUIRED)
        @Size(min = 3, message = "Account or email details required")
        @Size(max = MAX_DESTINATION_LENGTH, message = "Account details are too long") // bound
        String destination) {

  public PayoutRequest {
    destination = trim(destination);
  }
}
