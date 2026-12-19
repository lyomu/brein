package com.companybrain.storage;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** AWS Signature Version 4 for one request with the signed headers given. */
public final class Sigv4 {
  private Sigv4() {}

  public record Signed(String signature, String authorization, String signedHeaders) {}

  public static String sha256Hex(byte[] data) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
    } catch (java.security.NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private static byte[] hmac(byte[] key, String data) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(key, "HmacSHA256"));
      return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  /**
   * @param canonicalUri already percent-encoded path
   * @param query canonical query string (sorted, encoded), empty when none
   * @param headers lower-case header names to the values that are signed (must include host, x-amz-content-sha256, x-amz-date)
   * @param amzDate yyyyMMdd'T'HHmmss'Z'
   */
  public static Signed sign(String method, String canonicalUri, String query, Map<String, String> headers, String payloadHash, String amzDate,
      String region, String service, String accessKey, String secretKey) {
    var sorted = new TreeMap<>(headers);
    var canonicalHeaders = new StringBuilder();
    sorted.forEach((k, v) -> canonicalHeaders.append(k).append(':').append(v.trim()).append('\n'));
    String signedHeaders = String.join(";", sorted.keySet());
    String canonicalRequest = method + "\n" + canonicalUri + "\n" + query + "\n" + canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash;
    String date = amzDate.substring(0, 8);
    String scope = date + "/" + region + "/" + service + "/aws4_request";
    String toSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex(canonicalRequest.getBytes(StandardCharsets.UTF_8));
    byte[] k = hmac(("AWS4" + secretKey).getBytes(StandardCharsets.UTF_8), date);
    k = hmac(k, region);
    k = hmac(k, service);
    k = hmac(k, "aws4_request");
    String signature = HexFormat.of().formatHex(hmac(k, toSign));
    String authorization = "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;
    return new Signed(signature, authorization, signedHeaders);
  }
}
