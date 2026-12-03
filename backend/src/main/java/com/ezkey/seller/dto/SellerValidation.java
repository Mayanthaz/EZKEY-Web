package com.ezkey.seller.dto;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Shared rules for the seller request objects. Port of the constants in
 * {@code lib/validations/seller.ts}; keep both files in step (the frontend still uses the zod
 * version to check forms before sending).
 *
 * <p>Fields that zod left unbounded have an upper size limit here (marked "bound" in each request
 * class). Those limits only stop oversized requests; they do not change any business rule.
 */
public final class SellerValidation {

  private SellerValidation() {}

  public static final String PLATFORMS =
      "steam|epic|origin|uplay|gog|xbox|playstation|nintendo|battle_net|other";
  public static final String DELIVERY_TYPES = "instant|manual|service";
  public static final String LISTING_STATUSES = "draft|active|paused|sold_out|removed";
  public static final String PAYOUT_METHODS = "stripe|paypal|bank_transfer";

  /** The e-mail pattern zod uses for {@code z.string().email()}. */
  public static final String EMAIL =
      "^(?!\\.)(?!.*\\.\\.)([A-Za-z0-9_'+\\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}$";

  /** Same, but also accepts an empty string ({@code .optional().or(z.literal(""))}). */
  public static final String EMAIL_OR_EMPTY = "^$|" + EMAIL;

  public static final String REQUIRED = "Required";
  public static final String INVALID_OPTION = "Invalid option";

  // Bounds for fields zod left open.
  public static final int MAX_IMAGES = 10;
  public static final int MAX_URL_LENGTH = 2048;
  public static final int MAX_KEYS_PER_REQUEST = 1000;
  public static final int MAX_KEY_LENGTH = 500;
  public static final int MAX_SLUG_LENGTH = 100;
  public static final int MAX_REGION_LENGTH = 50;
  public static final int MAX_DESTINATION_LENGTH = 254;

  /** zod's {@code .trim()}: trims, keeping {@code null}. */
  static String trim(String value) {
    return value == null ? null : value.trim();
  }

  /** Trims every element, keeping {@code null} elements so validation can report them. */
  static List<String> trimAll(List<String> values) {
    if (values == null) {
      return null;
    }
    List<String> out = new ArrayList<>(values.size());
    for (String v : values) {
      out.add(trim(v));
    }
    return Collections.unmodifiableList(out);
  }
}
