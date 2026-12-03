package com.ezkey.seller.service;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.error.SellerException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

/**
 * Port of {@code app/api/seller/upload/route.ts}: saves listing images to
 * {@code public/uploads/listings} (or {@code SELLER_UPLOAD_DIR}) under a random name and returns
 * the same JSON.
 *
 * <p>Added (security): the type is decided from the file's first bytes, not from the name or the
 * browser-supplied content type, and must agree with the declared type. A script or HTML file
 * renamed to {@code .png} is refused. Files are written with {@code CREATE_NEW}, so an existing
 * file is never overwritten.
 */
@Service
public class SellerUploadService {

  private static final Logger log = LoggerFactory.getLogger(SellerUploadService.class);

  public static final long MAX_FILE_SIZE_BYTES = 5L * 1024 * 1024;
  public static final String PUBLIC_PREFIX = "/uploads/listings/";
  /** Names this service creates: {@code listing_<uuid>.<ext>}. Nothing else is ever served. */
  public static final Pattern FILE_NAME =
      Pattern.compile("^listing_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png|webp)$");

  private static final Map<String, String> ALLOWED =
      Map.of("image/jpeg", ".jpg", "image/png", ".png", "image/webp", ".webp");

  private final Path directory;

  public SellerUploadService(AppProperties props) {
    this.directory = resolveDirectory(props.getSeller().getUploadDir());
    log.info("Listing images are stored in {}", directory);
  }

  public Path directory() {
    return directory;
  }

  public Map<String, Object> store(MultipartFile file) {
    if (file == null || file.isEmpty()) {
      throw new SellerException(400, "BAD_REQUEST", "No file provided");
    }
    if (file.getSize() > MAX_FILE_SIZE_BYTES) {
      throw new SellerException(400, "FILE_TOO_LARGE", "File size exceeds the 5MB limit");
    }
    String declared = file.getContentType() == null ? "" : file.getContentType().toLowerCase();
    String detected = detectType(file);
    if (!ALLOWED.containsKey(declared) || !declared.equals(detected)) {
      throw new SellerException(400, "INVALID_FILE_TYPE",
          "Invalid file type. Allowed formats: PNG, JPEG, WEBP");
    }

    String fileName = "listing_" + UUID.randomUUID() + ALLOWED.get(detected);
    Path target = directory.resolve(fileName).normalize();
    if (!target.startsWith(directory)) {
      throw SellerException.badRequest("Invalid file name");
    }
    try {
      Files.createDirectories(directory);
      try (InputStream in = file.getInputStream()) {
        Files.write(target, in.readAllBytes(), StandardOpenOption.CREATE_NEW);
      }
    } catch (IOException e) {
      log.error("Saving upload to {} failed: {}", target, e.toString());
      throw new SellerException(500, "UPLOAD_ERROR", "Failed to upload image to internal server");
    }

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("url", PUBLIC_PREFIX + fileName);
    out.put("filename", fileName);
    out.put("size", file.getSize());
    return out;
  }

  /** The stored file for a public URL name, or {@code null} if the name is not one of ours. */
  public Path find(String fileName) {
    if (fileName == null || !FILE_NAME.matcher(fileName).matches()) {
      return null;
    }
    Path path = directory.resolve(fileName).normalize();
    return path.startsWith(directory) && Files.isRegularFile(path) ? path : null;
  }

  /** Content type from the file's magic bytes; {@code null} when it is none of the allowed ones. */
  static String detectType(MultipartFile file) {
    byte[] head = new byte[12];
    int read;
    try (InputStream in = file.getInputStream()) {
      read = in.readNBytes(head, 0, head.length);
    } catch (IOException e) {
      return null;
    }
    return detectType(head, read);
  }

  static String detectType(byte[] b, int len) {
    if (len >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
      return "image/jpeg";
    }
    if (len >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G'
        && b[4] == 0x0D && b[5] == 0x0A && b[6] == 0x1A && b[7] == 0x0A) {
      return "image/png";
    }
    if (len >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
        && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
      return "image/webp";
    }
    return null;
  }

  /**
   * {@code SELLER_UPLOAD_DIR} if set; otherwise {@code public/uploads/listings} of the Next.js
   * project, found the same way as {@code .env.local}: the working folder or its parent.
   */
  static Path resolveDirectory(String configured) {
    if (configured != null && !configured.isBlank()) {
      return Paths.get(configured.trim()).toAbsolutePath().normalize();
    }
    Path cwd = Paths.get("").toAbsolutePath();
    for (Path root : new Path[] {cwd, cwd.getParent()}) {
      if (root != null && Files.isRegularFile(root.resolve("package.json"))
          && Files.isDirectory(root.resolve("public"))) {
        return root.resolve("public").resolve("uploads").resolve("listings").normalize();
      }
    }
    return cwd.resolve("public").resolve("uploads").resolve("listings").normalize();
  }
}
