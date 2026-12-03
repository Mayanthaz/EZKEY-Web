package com.ezkey.seller.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.ezkey.seller.auth.SellerAuthService;
import com.ezkey.seller.auth.SellerUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class SellerUploadMvcTest {

  @TempDir static Path uploadDir;

  @DynamicPropertySource
  static void uploadFolder(DynamicPropertyRegistry registry) {
    registry.add("ezkey.seller.upload-dir", () -> uploadDir.toString());
  }

  private static final byte[] PNG = {
    (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 'I', 'H', 'D', 'R'
  };

  @Autowired private MockMvc mvc;
  @MockBean private SellerAuthService auth;

  @BeforeEach
  void signIn() {
    when(auth.authenticate(any(), any())).thenReturn(new SellerAuthService.Result(
        SellerAuthService.Outcome.OK,
        new SellerUser(UUID.randomUUID().toString(), "s@x.io", "seller", "s", "token")));
  }

  private long storedFiles() throws IOException {
    try (Stream<Path> files = Files.list(uploadDir)) {
      return files.count();
    }
  }

  @Test
  void storesARealImageAndServesItBack() throws Exception {
    String body = mvc.perform(multipart("/api/seller/upload")
            .file(new MockMultipartFile("file", "cover.png", "image/png", PNG)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.success").value(true))
        .andExpect(jsonPath("$.size").value(PNG.length))
        .andReturn().getResponse().getContentAsString();
    String url = new ObjectMapper().readTree(body).get("url").asText();
    assertThat(url).matches("/uploads/listings/listing_[0-9a-f-]{36}\\.png");

    mvc.perform(get(url))
        .andExpect(status().isOk())
        .andExpect(content().contentType("image/png"))
        .andExpect(header().string("X-Content-Type-Options", "nosniff"))
        .andExpect(content().bytes(PNG));
  }

  @Test
  void refusesAFileThatIsNotReallyAnImage() throws Exception {
    long before = storedFiles();
    mvc.perform(multipart("/api/seller/upload")
            .file(new MockMultipartFile("file", "cover.png", "image/png",
                "<html><script>alert(1)</script>".getBytes())))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("INVALID_FILE_TYPE"))
        .andExpect(jsonPath("$.error").value("Invalid file type. Allowed formats: PNG, JPEG, WEBP"));
    // A real PNG declared as JPEG is refused too: declared and actual type must agree.
    mvc.perform(multipart("/api/seller/upload")
            .file(new MockMultipartFile("file", "cover.jpg", "image/jpeg", PNG)))
        .andExpect(status().isBadRequest());
    assertThat(storedFiles()).isEqualTo(before);
  }

  @Test
  void refusesFilesOver5Mb() throws Exception {
    byte[] big = new byte[5 * 1024 * 1024 + 1];
    System.arraycopy(PNG, 0, big, 0, PNG.length);
    mvc.perform(multipart("/api/seller/upload")
            .file(new MockMultipartFile("file", "big.png", "image/png", big)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("FILE_TOO_LARGE"));
  }

  @Test
  void requiresAFile() throws Exception {
    mvc.perform(multipart("/api/seller/upload"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.error").value("No file provided"));
  }

  @Test
  void anonymousUploadsAreRefusedAndNothingIsStored() throws Exception {
    when(auth.authenticate(any(), any()))
        .thenReturn(new SellerAuthService.Result(SellerAuthService.Outcome.UNAUTHENTICATED, null));
    long before = storedFiles();
    mvc.perform(multipart("/api/seller/upload")
            .file(new MockMultipartFile("file", "cover.png", "image/png", PNG)))
        .andExpect(status().isUnauthorized());
    assertThat(storedFiles()).isEqualTo(before);
  }

  @Test
  void onlyServesNamesItCreated() throws Exception {
    Files.writeString(uploadDir.resolve("secret.txt"), "nope");
    mvc.perform(get("/uploads/listings/secret.txt")).andExpect(status().isNotFound());
    mvc.perform(get("/uploads/listings/..%2F..%2Fapplication.yml")).andExpect(status().isNotFound());
    mvc.perform(get("/uploads/listings/listing_" + UUID.randomUUID() + ".png"))
        .andExpect(status().isNotFound());
  }
}
