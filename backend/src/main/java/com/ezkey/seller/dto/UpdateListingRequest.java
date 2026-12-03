package com.ezkey.seller.dto;

import static com.ezkey.seller.dto.SellerValidation.*;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

/**
 * Port of {@code updateListingSchema} (PUT/PATCH /api/seller/listings/{id}): every field of
 * {@link CreateListingRequest} is optional, plus {@code status}. Rules apply only to fields that are
 * sent.
 *
 * <p>A class rather than a record so {@code original_price} can tell "not sent" (keep the current
 * value) from {@code null} (clear it), like the TypeScript {@code !== undefined} check.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public class UpdateListingRequest {

  @Size(min = 3, message = "Title must be at least 3 characters")
  @Size(max = 120, message = "Title must not exceed 120 characters")
  private String title;

  @Size(min = 10, message = "Description must be at least 10 characters")
  @Size(max = 5000, message = "Description must not exceed 5000 characters")
  private String description;

  @Size(max = 250, message = "Must not exceed 250 characters")
  private String shortDescription;

  @DecimalMin(value = "0", inclusive = false, message = "Price must be greater than $0.00")
  @DecimalMax(value = "100000", message = "Price cannot exceed $100,000")
  private BigDecimal price;

  @DecimalMin(value = "0", inclusive = false, message = "Original price must be greater than $0.00")
  private BigDecimal originalPrice;

  @JsonIgnore private boolean originalPriceProvided;

  @Size(min = 1, message = "Please select a category")
  @Size(max = MAX_SLUG_LENGTH, message = "Invalid category") // bound
  private String categorySlug;

  @Pattern(regexp = PLATFORMS, message = INVALID_OPTION)
  private String platform;

  @Size(max = MAX_REGION_LENGTH, message = "Invalid region") // bound
  private String region;

  @Pattern(regexp = DELIVERY_TYPES, message = INVALID_OPTION)
  private String deliveryType;

  @Size(min = 1, message = "At least one product image is required")
  @Size(max = MAX_IMAGES, message = "Too many images") // bound
  private List<
          @NotNull(message = REQUIRED)
          @Size(min = 1, message = "Invalid image")
          @Size(max = MAX_URL_LENGTH, message = "Invalid image") // bound
          String>
      images;

  @Size(max = MAX_KEYS_PER_REQUEST, message = "Too many keys in one request") // bound
  private List<
          @NotNull(message = REQUIRED)
          @Size(min = 3, message = "License key is too short")
          @Size(max = MAX_KEY_LENGTH, message = "License key is too long") // bound
          String>
      initialKeys;

  @Pattern(regexp = LISTING_STATUSES, message = INVALID_OPTION)
  private String status;

  public String getTitle() {
    return title;
  }

  public void setTitle(String title) {
    this.title = trim(title);
  }

  public String getDescription() {
    return description;
  }

  public void setDescription(String description) {
    this.description = trim(description);
  }

  public String getShortDescription() {
    return shortDescription;
  }

  public void setShortDescription(String shortDescription) {
    this.shortDescription = trim(shortDescription);
  }

  public BigDecimal getPrice() {
    return price;
  }

  public void setPrice(BigDecimal price) {
    this.price = price;
  }

  public BigDecimal getOriginalPrice() {
    return originalPrice;
  }

  public void setOriginalPrice(BigDecimal originalPrice) {
    this.originalPrice = originalPrice;
    this.originalPriceProvided = true;
  }

  /** True when the request contained {@code original_price}, even as {@code null}. */
  public boolean isOriginalPriceProvided() {
    return originalPriceProvided;
  }

  public String getCategorySlug() {
    return categorySlug;
  }

  public void setCategorySlug(String categorySlug) {
    this.categorySlug = categorySlug;
  }

  public String getPlatform() {
    return platform;
  }

  public void setPlatform(String platform) {
    this.platform = platform;
  }

  public String getRegion() {
    return region;
  }

  public void setRegion(String region) {
    this.region = region;
  }

  public String getDeliveryType() {
    return deliveryType;
  }

  public void setDeliveryType(String deliveryType) {
    this.deliveryType = deliveryType;
  }

  public List<String> getImages() {
    return images;
  }

  public void setImages(List<String> images) {
    this.images = images;
  }

  public List<String> getInitialKeys() {
    return initialKeys;
  }

  public void setInitialKeys(List<String> initialKeys) {
    this.initialKeys = trimAll(initialKeys);
  }

  public String getStatus() {
    return status;
  }

  public void setStatus(String status) {
    this.status = status;
  }
}
