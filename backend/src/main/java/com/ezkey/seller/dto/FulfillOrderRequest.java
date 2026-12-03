package com.ezkey.seller.dto;

import static com.ezkey.seller.dto.SellerValidation.*;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * Port of {@code fulfillOrderSchema} (POST /api/seller/orders/{id}/deliver). The order id comes
 * from the URL path, never from the body.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record FulfillOrderRequest(
    @NotNull(message = REQUIRED)
        @Size(min = 1, message = "Please provide the digital key(s) or access info")
        @Size(max = MAX_KEYS_PER_REQUEST, message = "Too many keys in one request") // bound
        List<
                @NotNull(message = REQUIRED)
                @Size(min = 1, message = "Please provide the digital key(s) or access info")
                @Size(max = MAX_KEY_LENGTH, message = "Key is too long") // bound
                String>
            keys,
    @Size(max = 1000, message = "Must not exceed 1000 characters") String deliveryNote) {

  public FulfillOrderRequest {
    keys = trimAll(keys);
    deliveryNote = trim(deliveryNote);
  }
}
