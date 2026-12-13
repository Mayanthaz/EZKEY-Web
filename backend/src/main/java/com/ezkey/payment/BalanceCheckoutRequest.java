package com.ezkey.payment;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * Body of {@code POST /api/checkout/balance}: pay from the buyer's EZKEY balance (funded through
 * PayHere Add funds). The price always comes from the listing in the database.
 * {@code idempotency_key} (a UUID the browser makes once per checkout) makes a retried request
 * return the first result instead of buying twice.
 */
public record BalanceCheckoutRequest(
    @JsonProperty("listing_id") @NotBlank String listingId,
    @NotNull @Min(1) @Max(10) Integer quantity,
    @JsonProperty("idempotency_key")
        @Pattern(regexp = "^[0-9a-fA-F-]{36}$", message = "Invalid request id")
        String idempotencyKey) {}
