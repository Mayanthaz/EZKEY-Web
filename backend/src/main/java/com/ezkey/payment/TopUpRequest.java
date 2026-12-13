package com.ezkey.payment;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/**
 * Body of {@code POST /api/checkout/topup}: how much to add (USD) plus the billing details PayHere
 * requires. Same field rules as {@link CheckoutRequest}.
 */
public record TopUpRequest(
    @NotNull
        @DecimalMin(value = "1.00", message = "Add at least $1")
        @DecimalMax(value = "500.00", message = "Add at most $500 at a time")
        @Digits(integer = 3, fraction = 2, message = "Use at most 2 decimals")
        BigDecimal amount,
    @JsonProperty("first_name") @NotBlank @Size(max = 50)
        @Pattern(regexp = CheckoutRequest.NAME, message = CheckoutRequest.MSG) String firstName,
    @JsonProperty("last_name") @NotBlank @Size(max = 50)
        @Pattern(regexp = CheckoutRequest.NAME, message = CheckoutRequest.MSG) String lastName,
    @NotBlank @Pattern(regexp = "^\\+?[0-9 ]{7,20}$", message = "Enter a valid phone number")
        String phone,
    @NotBlank @Size(max = 100)
        @Pattern(regexp = CheckoutRequest.TEXT, message = CheckoutRequest.MSG) String address,
    @NotBlank @Size(max = 50)
        @Pattern(regexp = CheckoutRequest.TEXT, message = CheckoutRequest.MSG) String city,
    @NotBlank @Size(max = 50)
        @Pattern(regexp = CheckoutRequest.NAME, message = CheckoutRequest.MSG) String country) {}
