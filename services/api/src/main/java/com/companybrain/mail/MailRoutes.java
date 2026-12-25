package com.companybrain.mail;

import com.companybrain.shared.Nullable;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/** The ways Brain can hand an outgoing message to the world: Amazon SES, Postmark, or the company's own SMTP server (ADR 0037). */
public final class MailRoutes {
  private MailRoutes() {}

  /** UNAVAILABLE: try the next route (and later again). PERMANENT: the message itself is refused; stop and show why. */
  static class SendException extends Exception {
    final boolean permanent;

    SendException(boolean permanent, String message) {
      super(message);
      this.permanent = permanent;
    }
  }

  record Outgoing(MimeMessage message, byte[] raw, String from, List<String> to, List<String> cc, List<String> bcc, String subject, String text,
      @Nullable String html, List<MailUploads.FileBytes> files, @Nullable String inReplyTo) {}

  interface Route {
    String name();

    boolean configured();

    /** Returns the provider's message id (may be empty). */
    String send(Outgoing out) throws SendException;
  }

  private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();

  private static String post(String name, HttpRequest req) throws SendException {
    HttpResponse<String> r;
    try {
      r = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
    } catch (java.io.IOException e) {
      throw new SendException(false, name + " could not be reached: " + e.getMessage());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new SendException(false, name + " was interrupted");
    }
    int s = r.statusCode();
    if (s >= 200 && s < 300) return r.body();
    String brief = r.body() == null ? "" : r.body().substring(0, Math.min(200, r.body().length()));
    // an account problem or an outage means "this route is down", not "this message is bad"
    if (s == 401 || s == 403 || s == 429 || s >= 500) throw new SendException(false, name + " answered " + s + " " + brief);
    throw new SendException(true, name + " refused the message (" + s + "): " + brief);
  }

  @Component
  @org.springframework.core.annotation.Order(1)
  static class Ses implements Route {
    private final JsonMapper json;
    private final String region, endpoint, accessKey, secretKey;

    Ses(JsonMapper json, @Value("${cb.mail.ses.region:us-east-1}") String region, @Value("${cb.mail.ses.endpoint:}") String endpoint,
        @Value("${cb.mail.ses.access-key:}") String accessKey, @Value("${cb.mail.ses.secret-key:}") String secretKey) {
      this.json = json;
      this.region = region;
      this.endpoint = endpoint.isBlank() ? "https://email." + region + ".amazonaws.com" : endpoint;
      this.accessKey = accessKey;
      this.secretKey = secretKey;
    }

    @Override
    public String name() {
      return "ses";
    }

    @Override
    public boolean configured() {
      return !accessKey.isBlank() && !secretKey.isBlank();
    }

    @Override
    public String send(Outgoing out) throws SendException {
      // the raw message has no Bcc header; SES delivers to everyone named in Destination
      byte[] body = json.writeValueAsString(Map.of("Content", Map.of("Raw", Map.of("Data", Base64.getEncoder().encodeToString(out.raw()))),
          "Destination", Map.of("ToAddresses", out.to(), "CcAddresses", out.cc(), "BccAddresses", out.bcc()))).getBytes(StandardCharsets.UTF_8);
      var uri = URI.create(endpoint + "/v2/email/outbound-emails");
      String amzDate = ZonedDateTime.now(ZoneOffset.UTC).format(DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'"));
      String host = uri.getPort() > 0 ? uri.getHost() + ":" + uri.getPort() : uri.getHost();
      String hash = com.companybrain.storage.Sigv4.sha256Hex(body);
      var headers = new TreeMap<String, String>();
      headers.put("host", host);
      headers.put("content-type", "application/json");
      headers.put("x-amz-content-sha256", hash);
      headers.put("x-amz-date", amzDate);
      var signed = com.companybrain.storage.Sigv4.sign("POST", "/v2/email/outbound-emails", "", headers, hash, amzDate, region, "ses", accessKey, secretKey);
      var req = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20)).header("content-type", "application/json").header("x-amz-date", amzDate)
          .header("x-amz-content-sha256", hash).header("Authorization", signed.authorization()).POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
      String resp = post("Amazon SES", req);
      try {
        return json.readTree(resp).path("MessageId").asString("");
      } catch (RuntimeException e) {
        return "";
      }
    }
  }

  @Component
  @org.springframework.core.annotation.Order(2)
  static class Postmark implements Route {
    private final JsonMapper json;
    private final String endpoint, token;

    Postmark(JsonMapper json, @Value("${cb.mail.postmark.endpoint:https://api.postmarkapp.com}") String endpoint, @Value("${cb.mail.postmark.token:}") String token) {
      this.json = json;
      this.endpoint = endpoint;
      this.token = token;
    }

    @Override
    public String name() {
      return "postmark";
    }

    @Override
    public boolean configured() {
      return !token.isBlank();
    }

    @Override
    public String send(Outgoing out) throws SendException {
      var payload = new java.util.LinkedHashMap<String, Object>();
      payload.put("From", out.from());
      payload.put("To", String.join(",", out.to()));
      if (!out.cc().isEmpty()) payload.put("Cc", String.join(",", out.cc()));
      if (!out.bcc().isEmpty()) payload.put("Bcc", String.join(",", out.bcc()));
      payload.put("Subject", out.subject());
      payload.put("TextBody", out.text());
      if (out.html() != null) payload.put("HtmlBody", out.html());
      if (!out.files().isEmpty()) payload.put("Attachments", out.files().stream().map(f -> {
        var a = new java.util.LinkedHashMap<String, Object>(Map.of("Name", f.fileName(), "ContentType", f.contentType(), "Content", Base64.getEncoder().encodeToString(f.bytes())));
        // a picture the HTML shows in place: Postmark sends it inline under this Content-ID
        if (f.contentId() != null) a.put("ContentID", "cid:" + f.contentId());
        return a;
      }).toList());
      payload.put("MessageStream", "outbound");
      if (out.inReplyTo() != null) payload.put("Headers", List.of(Map.of("Name", "In-Reply-To", "Value", out.inReplyTo()), Map.of("Name", "References", "Value", out.inReplyTo())));
      var req = HttpRequest.newBuilder(URI.create(endpoint + "/email")).timeout(Duration.ofSeconds(20)).header("content-type", "application/json")
          .header("accept", "application/json").header("X-Postmark-Server-Token", token).POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload))).build();
      String resp = post("Postmark", req);
      try {
        return json.readTree(resp).path("MessageID").asString("");
      } catch (RuntimeException e) {
        return "";
      }
    }
  }

  static byte[] rawOf(MimeMessage m) throws java.io.IOException, jakarta.mail.MessagingException {
    var bytes = new ByteArrayOutputStream();
    m.writeTo(bytes);
    return bytes.toByteArray();
  }

  static Session session() {
    return Session.getInstance(new java.util.Properties());
  }
}
