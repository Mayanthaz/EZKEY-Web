package com.ezkey.seller.security;

import com.ezkey.config.AppProperties;
import com.ezkey.seller.error.SellerException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * Encrypts game keys ({@code listing_keys.encrypted_key}) and bank details
 * ({@code vendor_details.bank_info}) before they are stored, with AES-256-GCM.
 *
 * <p>Stored format: {@code v1:<base64url(12-byte IV || ciphertext || 16-byte tag)>}. The {@code v1}
 * prefix allows a key rotation later.
 *
 * <p>Every value is bound to a <em>context</em> (for example {@code "listing_key:<listing id>"}),
 * passed as GCM associated data: a ciphertext copied to another listing or column will not decrypt.
 *
 * <p>The AES key is SHA-256 of {@code KEY_ENCRYPTION_SECRET}, which must be at least 32 characters
 * of random data (for example {@code openssl rand -base64 32}). If it is missing or too short, the
 * backend still starts (the admin panel does not need it) but every encrypt/decrypt call fails
 * with 503.
 */
@Service
public class KeyEncryptionService {

  private static final Logger log = LoggerFactory.getLogger(KeyEncryptionService.class);

  static final String PREFIX_V1 = "v1:";
  static final int MIN_SECRET_LENGTH = 32;
  private static final int IV_BYTES = 12;
  private static final int TAG_BITS = 128;
  private static final String TRANSFORMATION = "AES/GCM/NoPadding";

  private final SecretKeySpec key;
  private final SecureRandom random = new SecureRandom();

  @Autowired
  public KeyEncryptionService(AppProperties props) {
    this(props.getSeller().getKeyEncryptionSecret());
  }

  /** Builds the service from a secret directly (tests and tools). */
  public KeyEncryptionService(String secret) {
    if (secret == null || secret.isBlank()) {
      log.warn("KEY_ENCRYPTION_SECRET is not set: seller key vault and bank details are disabled.");
      this.key = null;
    } else if (secret.trim().length() < MIN_SECRET_LENGTH) {
      log.error("KEY_ENCRYPTION_SECRET is shorter than {} characters: encryption is disabled.",
          MIN_SECRET_LENGTH);
      this.key = null;
    } else {
      this.key = new SecretKeySpec(sha256(secret.trim()), "AES");
    }
  }

  public boolean isConfigured() {
    return key != null;
  }

  /** True when the value was produced by {@link #encrypt}. */
  public static boolean isEncrypted(String value) {
    return value != null && value.startsWith(PREFIX_V1);
  }

  public String encrypt(String plaintext, String context) {
    requireConfigured();
    if (plaintext == null) {
      throw new IllegalArgumentException("plaintext is required");
    }
    try {
      byte[] iv = new byte[IV_BYTES];
      random.nextBytes(iv);
      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
      cipher.updateAAD(aad(context));
      byte[] sealed = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
      byte[] out = ByteBuffer.allocate(iv.length + sealed.length).put(iv).put(sealed).array();
      return PREFIX_V1 + Base64.getUrlEncoder().withoutPadding().encodeToString(out);
    } catch (GeneralSecurityException e) {
      log.error("Encryption failed", e);
      throw SellerException.serverError("Could not secure the data.");
    }
  }

  /**
   * Decrypts a value produced by {@link #encrypt} with the same context. A wrong context, a
   * modified value or a different secret fails with 500 (the value is not returned).
   */
  public String decrypt(String stored, String context) {
    requireConfigured();
    if (!isEncrypted(stored)) {
      throw SellerException.serverError("Stored value is not encrypted.");
    }
    try {
      byte[] in = Base64.getUrlDecoder().decode(stored.substring(PREFIX_V1.length()));
      if (in.length <= IV_BYTES + TAG_BITS / 8) {
        throw new GeneralSecurityException("ciphertext too short");
      }
      Cipher cipher = Cipher.getInstance(TRANSFORMATION);
      cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, in, 0, IV_BYTES));
      cipher.updateAAD(aad(context));
      byte[] plain = cipher.doFinal(in, IV_BYTES, in.length - IV_BYTES);
      return new String(plain, StandardCharsets.UTF_8);
    } catch (GeneralSecurityException | IllegalArgumentException e) {
      // Do not log the value itself.
      log.error("Decryption failed for context {}: {}", context, e.getClass().getSimpleName());
      throw SellerException.serverError("Could not read the stored data.");
    }
  }

  /** Throws 503 when encryption is not configured. */
  public void requireConfigured() {
    if (key == null) {
      throw new SellerException(
          503, "NOT_CONFIGURED", "Secure key storage is not configured on the server.");
    }
  }

  private static byte[] aad(String context) {
    if (context == null || context.isBlank()) {
      throw new IllegalArgumentException("encryption context is required");
    }
    return context.getBytes(StandardCharsets.UTF_8);
  }

  private static byte[] sha256(String value) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }
}
