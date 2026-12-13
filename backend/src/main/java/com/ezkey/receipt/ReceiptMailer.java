package com.ezkey.receipt;

import com.ezkey.config.AppProperties;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/**
 * Sends email over SMTP with the {@code SMTP_*} / {@code MAIL_*} settings (works with any SMTP
 * provider: Gmail or Google Workspace with an app password, Zoho, Brevo, Amazon SES, ...).
 * Built from {@link AppProperties} rather than Spring's {@code spring.mail.*} so all settings use
 * the same environment variable names as the rest of the backend.
 */
@Component
public class ReceiptMailer {

  private final AppProperties.Mail mail;
  private volatile JavaMailSenderImpl sender;

  public ReceiptMailer(AppProperties props) {
    this.mail = props.getMail();
  }

  public boolean isConfigured() {
    return mail.isConfigured();
  }

  /** Sends one email with an HTML body and a plain text alternative. Throws if it was not accepted. */
  public void send(String to, String subject, String html, String text) throws Exception {
    if (!isConfigured()) {
      throw new IllegalStateException("Email is not configured (SMTP_HOST, MAIL_FROM).");
    }
    JavaMailSenderImpl s = sender();
    MimeMessage message = s.createMimeMessage();
    MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
    helper.setFrom(new InternetAddress(mail.getFrom(), mail.getFromName(), StandardCharsets.UTF_8.name()));
    helper.setReplyTo(mail.getReplyTo());
    helper.setTo(to);
    helper.setSubject(subject);
    helper.setText(text, html);
    s.send(message);
  }

  private JavaMailSenderImpl sender() {
    JavaMailSenderImpl s = sender;
    if (s == null) {
      synchronized (this) {
        if (sender == null) {
          sender = build();
        }
        s = sender;
      }
    }
    return s;
  }

  private JavaMailSenderImpl build() {
    JavaMailSenderImpl s = new JavaMailSenderImpl();
    s.setHost(mail.getHost());
    s.setPort(mail.getPort());
    s.setDefaultEncoding(StandardCharsets.UTF_8.name());
    boolean auth = !mail.getUsername().isEmpty();
    if (auth) {
      s.setUsername(mail.getUsername());
      s.setPassword(mail.getPassword());
    }
    Properties p = s.getJavaMailProperties();
    p.put("mail.transport.protocol", "smtp");
    p.put("mail.smtp.auth", String.valueOf(auth));
    p.put("mail.smtp.connectiontimeout", "10000");
    p.put("mail.smtp.timeout", "20000");
    p.put("mail.smtp.writetimeout", "20000");
    switch (mail.getSecurity()) {
      case "ssl" -> {
        p.put("mail.smtp.ssl.enable", "true");
        p.put("mail.smtp.ssl.checkserveridentity", "true");
      }
      case "none" -> { }
      default -> {
        p.put("mail.smtp.starttls.enable", "true");
        p.put("mail.smtp.starttls.required", "true");
        p.put("mail.smtp.ssl.checkserveridentity", "true");
      }
    }
    return s;
  }
}
