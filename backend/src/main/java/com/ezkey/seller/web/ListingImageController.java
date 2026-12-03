package com.ezkey.seller.web;

import com.ezkey.seller.service.SellerUploadService;
import java.nio.file.Path;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * Serves uploaded listing images at the same public URL the Next.js app used
 * ({@code /uploads/listings/<name>}). Next.js only serves {@code public/} files that existed when
 * the site was built, so images uploaded later must come from here (Next.js forwards
 * {@code /uploads/*} to this backend).
 *
 * <p>Public (listing images appear on the marketplace). Only names created by
 * {@link SellerUploadService} are served, always as images with {@code nosniff}.
 */
@RestController
public class ListingImageController {

  private final SellerUploadService uploads;

  public ListingImageController(SellerUploadService uploads) {
    this.uploads = uploads;
  }

  @GetMapping("/uploads/listings/{fileName:.+}")
  public ResponseEntity<Resource> image(@PathVariable String fileName) {
    Path path = uploads.find(fileName);
    if (path == null) {
      return ResponseEntity.notFound().build();
    }
    MediaType type = fileName.endsWith(".png") ? MediaType.IMAGE_PNG
        : fileName.endsWith(".webp") ? MediaType.parseMediaType("image/webp")
        : MediaType.IMAGE_JPEG;
    return ResponseEntity.ok()
        .contentType(type)
        // Names are random and never reused, so the file never changes.
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(365)).cachePublic().immutable())
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .body(new FileSystemResource(path));
  }
}
