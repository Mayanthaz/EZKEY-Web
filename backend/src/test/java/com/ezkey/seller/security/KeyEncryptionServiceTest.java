package com.ezkey.seller.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ezkey.seller.error.SellerException;
import org.junit.jupiter.api.Test;

class KeyEncryptionServiceTest {

  private static final String SECRET = "0123456789abcdef0123456789abcdef-test-only";

  private final KeyEncryptionService crypto = new KeyEncryptionService(SECRET);

  @Test
  void roundTrips() {
    String stored = crypto.encrypt("ABCD-EFGH-IJKL-MNOP", "listing_key:L1");
    assertThat(stored).startsWith("v1:").doesNotContain("ABCD");
    assertThat(KeyEncryptionService.isEncrypted(stored)).isTrue();
    assertThat(crypto.decrypt(stored, "listing_key:L1")).isEqualTo("ABCD-EFGH-IJKL-MNOP");
  }

  @Test
  void usesAFreshIvEveryTime() {
    assertThat(crypto.encrypt("same", "ctx")).isNotEqualTo(crypto.encrypt("same", "ctx"));
  }

  @Test
  void refusesAValueMovedToAnotherContext() {
    String stored = crypto.encrypt("KEY", "listing_key:L1");
    assertThatThrownBy(() -> crypto.decrypt(stored, "listing_key:L2"))
        .isInstanceOf(SellerException.class);
  }

  @Test
  void refusesATamperedValue() {
    String stored = crypto.encrypt("KEY", "ctx");
    // Flip a character in the middle (the last base64 character can hold unused padding bits).
    int i = stored.length() / 2;
    char c = stored.charAt(i);
    String tampered = stored.substring(0, i) + (c == 'A' ? 'B' : 'A') + stored.substring(i + 1);
    assertThatThrownBy(() -> crypto.decrypt(tampered, "ctx")).isInstanceOf(SellerException.class);
  }

  @Test
  void refusesAValueEncryptedWithAnotherSecret() {
    String stored =
        new KeyEncryptionService("another-secret-that-is-long-enough-1234").encrypt("KEY", "ctx");
    assertThatThrownBy(() -> crypto.decrypt(stored, "ctx")).isInstanceOf(SellerException.class);
  }

  @Test
  void isDisabledWithoutAStrongSecret() {
    for (String secret : new String[] {null, "", "too-short"}) {
      KeyEncryptionService disabled = new KeyEncryptionService(secret);
      assertThat(disabled.isConfigured()).isFalse();
      assertThatThrownBy(() -> disabled.encrypt("KEY", "ctx"))
          .isInstanceOfSatisfying(SellerException.class,
              e -> assertThat(e.getStatus()).isEqualTo(503));
    }
  }
}
