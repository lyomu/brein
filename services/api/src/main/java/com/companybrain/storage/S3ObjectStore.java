package com.companybrain.storage;

import com.companybrain.shared.ApiException;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** S3-compatible store (MinIO), path-style addressing, one bucket created on first use. */
@Component
class S3ObjectStore implements ObjectStore {
  private static final DateTimeFormatter AMZ = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

  private final String endpoint;
  private final String bucket;
  private final String region;
  private final String accessKey;
  private final String secretKey;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
  private final AtomicBoolean bucketReady = new AtomicBoolean(false);

  S3ObjectStore(@Value("${cb.storage.endpoint:}") String endpoint, @Value("${cb.storage.bucket:company-brain}") String bucket,
      @Value("${cb.storage.region:us-east-1}") String region, @Value("${cb.storage.access-key:}") String accessKey,
      @Value("${cb.storage.secret-key:}") String secretKey) {
    this.endpoint = endpoint == null ? "" : endpoint.replaceAll("/+$", "");
    this.bucket = bucket;
    this.region = region;
    this.accessKey = accessKey;
    this.secretKey = secretKey;
  }

  @Override
  public boolean enabled() {
    return !endpoint.isBlank() && !accessKey.isBlank() && !secretKey.isBlank();
  }

  private static String encodePath(String key) {
    var out = new StringBuilder();
    for (String part : key.split("/", -1)) {
      if (out.length() > 0 || key.startsWith("/")) out.append('/');
      out.append(URLEncoder.encode(part, StandardCharsets.UTF_8).replace("+", "%20").replace("*", "%2A").replace("%7E", "~"));
    }
    return out.toString();
  }

  private HttpResponse<byte[]> call(String method, String path, byte[] body, String contentType) throws IOException, InterruptedException {
    URI uri = URI.create(endpoint + path);
    String host = uri.getPort() > 0 ? uri.getHost() + ":" + uri.getPort() : uri.getHost();
    byte[] payload = body == null ? new byte[0] : body;
    String hash = Sigv4.sha256Hex(payload);
    String now = AMZ.format(ZonedDateTime.now(ZoneOffset.UTC));
    var headers = new LinkedHashMap<String, String>();
    headers.put("host", host);
    headers.put("x-amz-content-sha256", hash);
    headers.put("x-amz-date", now);
    var signed = Sigv4.sign(method, path, "", headers, hash, now, region, "s3", accessKey, secretKey);
    var b = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(30))
        .header("x-amz-content-sha256", hash).header("x-amz-date", now).header("Authorization", signed.authorization());
    if (contentType != null) b.header("Content-Type", contentType);
    b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(payload));
    return http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
  }

  private void ensureBucket() throws IOException, InterruptedException {
    if (bucketReady.get()) return;
    var r = call("PUT", "/" + bucket, null, null);
    // 200 created, 409 already ours.
    if (r.statusCode() / 100 != 2 && r.statusCode() != 409) throw new IOException("bucket " + r.statusCode());
    bucketReady.set(true);
  }

  private static ApiException unavailable(Exception e) {
    if (e instanceof InterruptedException) Thread.currentThread().interrupt();
    return new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "storage_unavailable", "File storage is not available right now. Try again in a moment.");
  }

  @Override
  public void put(String key, byte[] bytes, String contentType) {
    try {
      ensureBucket();
      var r = call("PUT", "/" + bucket + encodePath("/" + key), bytes, contentType);
      if (r.statusCode() / 100 != 2) throw new IOException("put " + r.statusCode());
    } catch (IOException | InterruptedException e) {
      throw unavailable(e);
    }
  }

  @Override
  public byte[] get(String key) {
    try {
      var r = call("GET", "/" + bucket + encodePath("/" + key), null, null);
      if (r.statusCode() == 404) throw ApiException.notFound("File not found.");
      if (r.statusCode() / 100 != 2) throw new IOException("get " + r.statusCode());
      return r.body();
    } catch (IOException | InterruptedException e) {
      throw unavailable(e);
    }
  }

  @Override
  public void delete(String key) {
    try {
      var r = call("DELETE", "/" + bucket + encodePath("/" + key), null, null);
      if (r.statusCode() / 100 != 2 && r.statusCode() != 404) throw new IOException("delete " + r.statusCode());
    } catch (IOException | InterruptedException e) {
      throw unavailable(e);
    }
  }
}
