package com.ezkey.payment;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Body of {@code POST /api/checkout/payhere}. Billing details are required by PayHere. The price,
 * currency, e-mail and everything that goes into the hash are taken from the server, never from
 * this request. Text fields allow letters, digits and common punctuation only (PayHere rejects
 * emojis and script content).
 */
public record CheckoutRequest(
    @JsonProperty("listing_id") @NotBlank String listingId,
    @NotNull @Min(1) @Max(10) Integer quantity,
    @JsonProperty("first_name") @NotBlank @Size(max = 50) @Pattern(regexp = NAME, message = MSG)
        String firstName,
    @JsonProperty("last_name") @NotBlank @Size(max = 50) @Pattern(regexp = NAME, message = MSG)
        String lastName,
    @NotBlank @Pattern(regexp = "^\\+?[0-9 ]{7,20}$", message = "Enter a valid phone number")
        String phone,
    @NotBlank @Size(max = 100) @Pattern(regexp = TEXT, message = MSG) String address,
    @NotBlank @Size(max = 50) @Pattern(regexp = TEXT, message = MSG) String city,
    @NotBlank @Size(max = 50) @Pattern(regexp = NAME, message = MSG) String country) {

  static final String NAME = "^[\\p{L}\\p{M} .'\\-]+$";
  static final String TEXT = "^[\\p{L}\\p{M}\\p{N} .,'#/()\\-]+$";
  static final String MSG = "Contains characters that are not allowed";
}
