package com.ezkey.seller.web;

import static com.ezkey.seller.web.RouteErrors.orServerError;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.dto.AddKeysRequest;
import com.ezkey.seller.dto.CreateListingRequest;
import com.ezkey.seller.dto.UpdateListingRequest;
import com.ezkey.seller.error.SellerException;
import com.ezkey.seller.security.SellerAuditLogger;
import com.ezkey.seller.security.SellerRateLimiter;
import com.ezkey.seller.service.SellerListingService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

/**
 * Ports of {@code app/api/seller/listings/route.ts}, {@code listings/[id]/route.ts} and
 * {@code listings/[id]/keys/route.ts}. Same paths, status codes and JSON.
 */
@RestController
@RequestMapping("/api/seller/listings")
public class SellerListingController {

  private final SellerListingService listings;
  private final SellerRateLimiter rateLimiter;
  private final SellerAuditLogger audit;

  public SellerListingController(
      SellerListingService listings, SellerRateLimiter rateLimiter, SellerAuditLogger audit) {
    this.listings = listings;
    this.rateLimiter = rateLimiter;
    this.audit = audit;
  }

  @GetMapping
  public Map<String, Object> list(SellerUser seller) {
    List<Map<String, Object>> result =
        orServerError("Failed to fetch listings", () -> listings.list(seller.id()));
    return ok("listings", result);
  }

  @PostMapping
  public ResponseEntity<Map<String, Object>> create(
      SellerUser seller, @Valid @RequestBody CreateListingRequest body, HttpServletRequest request) {
    Map<String, Object> listing =
        orServerError("Failed to create listing", () -> listings.create(seller.id(), body));
    audit.record(seller, "listing.create", "listing", (String) listing.get("id"),
        Map.of("keys", body.initialKeys() == null ? 0 : body.initialKeys().size()), request);
    return ResponseEntity.status(HttpStatus.CREATED).body(ok("listing", listing));
  }

  @GetMapping("/{id}")
  public Map<String, Object> get(SellerUser seller, @PathVariable String id) {
    Map<String, Object> listing = listings.get(seller.id(), id);
    if (listing == null) {
      throw SellerException.notFound("Listing not found or access denied");
    }
    return ok("listing", listing);
  }

  @RequestMapping(value = "/{id}", method = {RequestMethod.PUT, RequestMethod.PATCH})
  public Map<String, Object> update(
      SellerUser seller, @PathVariable String id, @Valid @RequestBody UpdateListingRequest body) {
    Map<String, Object> updated =
        orServerError("Failed to update listing", () -> listings.update(seller.id(), id, body));
    if (updated == null) {
      throw SellerException.notFound("Listing not found or unauthorized");
    }
    return ok("listing", updated);
  }

  @DeleteMapping("/{id}")
  public Map<String, Object> delete(
      SellerUser seller, @PathVariable String id, HttpServletRequest request) {
    if (!listings.delete(seller.id(), id)) {
      throw SellerException.notFound("Listing not found or unable to delete");
    }
    audit.record(seller, "listing.delete", "listing", id, null, request);
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("message", "Listing deleted");
    return out;
  }

  @GetMapping("/{id}/keys")
  public Map<String, Object> keys(SellerUser seller, @PathVariable String id) {
    return orServerError("Failed to load keys", () -> listings.keySummary(seller.id(), id));
  }

  @PostMapping("/{id}/keys")
  public Map<String, Object> addKeys(
      SellerUser seller,
      @PathVariable String id,
      @Valid @RequestBody AddKeysRequest body,
      HttpServletRequest request) {
    rateLimiter.check(SellerRateLimiter.Limit.ADD_KEYS, seller.id());
    Map<String, Object> result =
        orServerError("Failed to add keys", () -> listings.addKeys(seller.id(), id, body.keys()));
    // Counts only - never the key values.
    audit.record(seller, "listing.keys_added", "listing", id,
        Map.of("added", result.get("addedCount"), "stock", result.get("newStock")), request);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("message", "Successfully added " + result.get("addedCount") + " key(s) to vault");
    out.putAll(result);
    return out;
  }

  static Map<String, Object> ok(String key, Object value) {
    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put(key, value);
    return out;
  }
}
