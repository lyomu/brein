package com.companybrain.meetings;

import com.companybrain.shared.ApiException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * A speech-to-text service with the OpenAI-style route {@code POST {url}/audio/transcriptions} (multipart: file, model),
 * such as the self-hosted Whisper server in the compose stack (ADR 0032). Off unless a URL is set.
 */
@Component
class RestSpeechToText implements SpeechToText {
  private static final JsonMapper JSON = JsonMapper.builder().build();

  private final String url;
  private final String model;
  private final String apiKey;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  RestSpeechToText(@Value("${cb.transcription.url:}") String url, @Value("${cb.transcription.model:Systran/faster-whisper-small}") String model,
      @Value("${cb.transcription.api-key:}") String apiKey) {
    this.url = url == null ? "" : url.replaceAll("/+$", "");
    this.model = model;
    this.apiKey = apiKey;
  }

  @Override
  public boolean enabled() {
    return !url.isBlank();
  }

  @Override
  public String transcribe(String fileName, String contentType, byte[] audio) {
    if (!enabled()) throw ApiException.conflict("transcription_off", "Audio transcription is not set up for this installation.");
    String boundary = "cb" + UUID.randomUUID().toString().replace("-", "");
    var out = new ByteArrayOutputStream();
    try {
      out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n" + model + "\r\n").getBytes(StandardCharsets.UTF_8));
      out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\njson\r\n").getBytes(StandardCharsets.UTF_8));
      String safe = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
      out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + safe + "\"\r\nContent-Type: " + contentType + "\r\n\r\n")
          .getBytes(StandardCharsets.UTF_8));
      out.write(audio);
      out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
      var b = HttpRequest.newBuilder(URI.create(url + "/audio/transcriptions")).timeout(Duration.ofMinutes(10))
          .header("Content-Type", "multipart/form-data; boundary=" + boundary)
          .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()));
      if (!apiKey.isBlank()) b.header("Authorization", "Bearer " + apiKey);
      HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
      if (r.statusCode() / 100 != 2) throw failed();
      String text = JSON.readTree(r.body()).path("text").asString("").strip();
      if (text.isEmpty()) throw ApiException.badRequest("no_speech", "No speech could be found in that recording.");
      return text;
    } catch (IOException e) {
      throw failed();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw failed();
    }
  }

  private static ApiException failed() {
    return new ApiException(HttpStatus.BAD_GATEWAY, "transcription_failed", "The transcription service could not read that recording. Try again.");
  }
}
