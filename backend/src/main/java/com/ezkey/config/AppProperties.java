package com.ezkey.config;

import com.ezkey.env.DotEnvEnvironmentPostProcessor;
import java.util.Arrays;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Mirrors the {@code process.env.*} reads scattered through the TypeScript backend.
 *
 * <p>Every property is bound from the environment variable names that already exist in
 * {@code .env.example} / {@code .env.local}, so no env file has to change. Values that are not set
 * resolve to the same fallbacks the TypeScript code used (empty string, or the Didit production
 * base URL). See {@link DotEnvEnvironmentPostProcessor} for how {@code .env.local} gets loaded.
 */
@Component
@ConfigurationProperties(prefix = "ezkey")
public class AppProperties {

  private Supabase supabase = new Supabase();
  private String siteUrl = "";
  private Didit didit = new Didit();
  private Cors cors = new Cors();
  private Cookies cookies = new Cookies();
  private Seller seller = new Seller();
  private PayHere payhere = new PayHere();

  /** Port of {@code hasEnvVars} in {@code lib/utils.ts}. */
  public boolean hasEnvVars() {
    return notBlank(supabase.getUrl()) && notBlank(supabase.getAnonKey());
  }

  /** Port of {@code createAdminClient()} returning {@code null} in {@code lib/supabase/admin.ts}. */
  public boolean hasAdminClient() {
    return notBlank(supabase.getUrl()) && notBlank(supabase.getServiceRoleKey());
  }

  private static boolean notBlank(String value) {
    return value != null && !value.trim().isEmpty();
  }

  public Supabase getSupabase() {
    return supabase;
  }

  public void setSupabase(Supabase supabase) {
    this.supabase = supabase;
  }

  public String getSiteUrl() {
    return siteUrl;
  }

  public void setSiteUrl(String siteUrl) {
    this.siteUrl = siteUrl;
  }

  public Didit getDidit() {
    return didit;
  }

  public void setDidit(Didit didit) {
    this.didit = didit;
  }

  public Cors getCors() {
    return cors;
  }

  public void setCors(Cors cors) {
    this.cors = cors;
  }

  public Cookies getCookies() {
    return cookies;
  }

  public void setCookies(Cookies cookies) {
    this.cookies = cookies;
  }

  public Seller getSeller() {
    return seller;
  }

  public void setSeller(Seller seller) {
    this.seller = seller;
  }

  public PayHere getPayhere() {
    return payhere;
  }

  public void setPayhere(PayHere payhere) {
    this.payhere = payhere;
  }

  public static class Supabase {
    private String url = "";
    private String anonKey = "";
    private String serviceRoleKey = "";

    public String getUrl() {
      return url;
    }

    public void setUrl(String url) {
      this.url = url;
    }

    public String getAnonKey() {
      return anonKey;
    }

    public void setAnonKey(String anonKey) {
      this.anonKey = anonKey;
    }

    public String getServiceRoleKey() {
      return serviceRoleKey;
    }

    public void setServiceRoleKey(String serviceRoleKey) {
      this.serviceRoleKey = serviceRoleKey;
    }
  }

  public static class Didit {
    private String apiBaseUrl = "https://verification.didit.me";
    private String apiKey = "";
    private String webhookSecret = "";
    /** {@code DIDIT_WORKFLOW_ID}; default is the workflow the TypeScript code uses. */
    private String workflowId = "0a73d8b2-2692-405d-93b0-1e7c592b3f18";

    public String getWorkflowId() {
      return workflowId == null || workflowId.isBlank()
          ? "0a73d8b2-2692-405d-93b0-1e7c592b3f18"
          : workflowId.trim();
    }

    public void setWorkflowId(String workflowId) {
      this.workflowId = workflowId;
    }

    public String getApiBaseUrl() {
      return apiBaseUrl;
    }

    public void setApiBaseUrl(String apiBaseUrl) {
      this.apiBaseUrl = apiBaseUrl;
    }

    public String getApiKey() {
      return apiKey;
    }

    public void setApiKey(String apiKey) {
      this.apiKey = apiKey;
    }

    public String getWebhookSecret() {
      return webhookSecret;
    }

    public void setWebhookSecret(String webhookSecret) {
      this.webhookSecret = webhookSecret;
    }
  }

  public static class Cors {
    private String allowedOrigins = "http://localhost:3000";

    public List<String> allowedOriginsList() {
      return Arrays.stream(allowedOrigins.split(","))
          .map(String::trim)
          .filter(value -> !value.isEmpty())
          .toList();
    }

    public String getAllowedOrigins() {
      return allowedOrigins;
    }

    public void setAllowedOrigins(String allowedOrigins) {
      this.allowedOrigins = allowedOrigins;
    }
  }

  public static class Cookies {
    private boolean secure = false;

    public boolean isSecure() {
      return secure;
    }

    public void setSecure(boolean secure) {
      this.secure = secure;
    }
  }

  /** Seller API settings. */
  public static class Seller {
    /**
     * Secret used to encrypt game keys and bank details before they are stored
     * ({@code KEY_ENCRYPTION_SECRET}). Losing it makes stored keys unreadable.
     */
    private String keyEncryptionSecret = "";

    /**
     * Folder for listing images ({@code SELLER_UPLOAD_DIR}). Empty means
     * {@code public/uploads/listings} of the Next.js project next to this backend.
     */
    private String uploadDir = "";

    public String getUploadDir() {
      return uploadDir;
    }

    public void setUploadDir(String uploadDir) {
      this.uploadDir = uploadDir;
    }

    public String getKeyEncryptionSecret() {
      return keyEncryptionSecret;
    }

    public void setKeyEncryptionSecret(String keyEncryptionSecret) {
      this.keyEncryptionSecret = keyEncryptionSecret;
    }
  }

  /** PayHere payment gateway ({@code PAYHERE_*} environment variables). */
  public static class PayHere {
    private String mode = "sandbox";
    private String merchantId = "";
    private String merchantSecret = "";
    private String appId = "";
    private String appSecret = "";
    private String notifyUrl = "";
    private String allowedCurrencies = "LKR,USD";
    private int orderExpiryMinutes = 30;
    private int maxPendingOrdersPerBuyer = 3;

    public boolean isLive() {
      return "live".equalsIgnoreCase(mode == null ? "" : mode.trim());
    }

    /** Merchant ID and secret are both set. */
    public boolean isConfigured() {
      return notBlank(merchantId) && notBlank(merchantSecret);
    }

    /** Retrieval API credentials are set. */
    public boolean hasApiCredentials() {
      return notBlank(appId) && notBlank(appSecret);
    }

    public String baseUrl() {
      // The live host must include "www" (PayHere error PH-0022 otherwise).
      return isLive() ? "https://www.payhere.lk" : "https://sandbox.payhere.lk";
    }

    public String checkoutUrl() {
      return baseUrl() + "/pay/checkout";
    }

    public List<String> allowedCurrenciesList() {
      return Arrays.stream((allowedCurrencies == null ? "" : allowedCurrencies).split(","))
          .map(v -> v.trim().toUpperCase(java.util.Locale.ROOT))
          .filter(v -> !v.isEmpty())
          .toList();
    }

    public String getMode() {
      return mode;
    }

    public void setMode(String mode) {
      this.mode = mode;
    }

    public String getMerchantId() {
      return merchantId == null ? "" : merchantId.trim();
    }

    public void setMerchantId(String merchantId) {
      this.merchantId = merchantId;
    }

    public String getMerchantSecret() {
      return merchantSecret == null ? "" : merchantSecret.trim();
    }

    public void setMerchantSecret(String merchantSecret) {
      this.merchantSecret = merchantSecret;
    }

    public String getAppId() {
      return appId == null ? "" : appId.trim();
    }

    public void setAppId(String appId) {
      this.appId = appId;
    }

    public String getAppSecret() {
      return appSecret == null ? "" : appSecret.trim();
    }

    public void setAppSecret(String appSecret) {
      this.appSecret = appSecret;
    }

    public String getNotifyUrl() {
      return notifyUrl == null ? "" : notifyUrl.trim();
    }

    public void setNotifyUrl(String notifyUrl) {
      this.notifyUrl = notifyUrl;
    }

    public String getAllowedCurrencies() {
      return allowedCurrencies;
    }

    public void setAllowedCurrencies(String allowedCurrencies) {
      this.allowedCurrencies = allowedCurrencies;
    }

    public int getOrderExpiryMinutes() {
      return Math.max(10, orderExpiryMinutes);
    }

    public void setOrderExpiryMinutes(int orderExpiryMinutes) {
      this.orderExpiryMinutes = orderExpiryMinutes;
    }

    public int getMaxPendingOrdersPerBuyer() {
      return Math.max(1, maxPendingOrdersPerBuyer);
    }

    public void setMaxPendingOrdersPerBuyer(int maxPendingOrdersPerBuyer) {
      this.maxPendingOrdersPerBuyer = maxPendingOrdersPerBuyer;
    }
  }
}
