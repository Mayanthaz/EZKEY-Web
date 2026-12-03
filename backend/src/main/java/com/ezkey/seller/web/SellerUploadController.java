package com.ezkey.seller.web;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.security.SellerAuditLogger;
import com.ezkey.seller.security.SellerRateLimiter;
import com.ezkey.seller.service.SellerUploadService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Port of {@code app/api/seller/upload/route.ts} (POST, multipart field {@code file}). */
@RestController
public class SellerUploadController {

  private final SellerUploadService uploads;
  private final SellerRateLimiter rateLimiter;
  private final SellerAuditLogger audit;

  public SellerUploadController(
      SellerUploadService uploads, SellerRateLimiter rateLimiter, SellerAuditLogger audit) {
    this.uploads = uploads;
    this.rateLimiter = rateLimiter;
    this.audit = audit;
  }

  @PostMapping("/api/seller/upload")
  public Map<String, Object> upload(
      SellerUser seller,
      @RequestParam(value = "file", required = false) MultipartFile file,
      HttpServletRequest request) {
    rateLimiter.check(SellerRateLimiter.Limit.UPLOAD, seller.id());
    Map<String, Object> result = uploads.store(file);
    audit.record(seller, "listing.image_uploaded", "file", (String) result.get("filename"),
        Map.of("bytes", result.get("size")), request);
    return result;
  }
}
