package com.ezkey.seller.dto;

import static com.ezkey.seller.dto.SellerValidation.*;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

/** Port of {@code createListingSchema} (POST /api/seller/listings). */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record CreateListingRequest(
    @NotNull(message = REQUIRED)
        @Size(min = 3, message = "Title must be at least 3 characters")
        @Size(max = 120, message = "Title must not exceed 120 characters")
        String title,
    @NotNull(message = REQUIRED)
        @Size(min = 10, message = "Description must be at least 10 characters")
        @Size(max = 5000, message = "Description must not exceed 5000 characters")
        String description,
    @Size(max = 250, message = "Must not exceed 250 characters") String shortDescription,
    @NotNull(message = REQUIRED)
        @DecimalMin(value = "0", inclusive = false, message = "Price must be greater than $0.00")
        @DecimalMax(value = "100000", message = "Price cannot exceed $100,000")
        BigDecimal price,
    @DecimalMin(
            value = "0",
            inclusive = false,
            message = "Original price must be greater than $0.00")
        BigDecimal originalPrice,
    @NotNull(message = REQUIRED)
        @Size(min = 1, message = "Please select a category")
        @Size(max = MAX_SLUG_LENGTH, message = "Invalid category") // bound
        String categorySlug,
    @NotNull(message = REQUIRED) @Pattern(regexp = PLATFORMS, message = INVALID_OPTION)
        String platform,
    @Size(max = MAX_REGION_LENGTH, message = "Invalid region") // bound
        String region,
    @NotNull(message = REQUIRED) @Pattern(regexp = DELIVERY_TYPES, message = INVALID_OPTION)
        String deliveryType,
    @NotNull(message = REQUIRED)
        @Size(min = 1, message = "At least one product image is required")
        @Size(max = MAX_IMAGES, message = "Too many images") // bound
        List<
                @NotNull(message = REQUIRED)
                @Size(min = 1, message = "Invalid image")
                @Size(max = MAX_URL_LENGTH, message = "Invalid image") // bound
                String>
            images,
    @Size(max = MAX_KEYS_PER_REQUEST, message = "Too many keys in one request") // bound
        List<
                @NotNull(message = REQUIRED)
                @Size(min = 3, message = "License key is too short")
                @Size(max = MAX_KEY_LENGTH, message = "License key is too long") // bound
                String>
            initialKeys) {

  public CreateListingRequest {
    title = trim(title);
    description = trim(description);
    shortDescription = trim(shortDescription);
    region = region == null ? "global" : region; // z.string().default("global")
    initialKeys = trimAll(initialKeys);
  }
}
