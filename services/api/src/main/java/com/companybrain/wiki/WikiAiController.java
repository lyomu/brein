package com.companybrain.wiki;

import com.companybrain.ai.AiGateway;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;

/**
 * AI skills on a wiki page (improve, proofread, reformat, edit, explain, summarise, action items,
 * ask). The result streams back as server-sent events ({@code delta}, then {@code done} or
 * {@code error}), as in the assistant (ADR 0015). Nothing is written to the page here: the browser
 * shows the result and applies it through the editor, so it goes the way typing does.
 */
@RestController
@RequestMapping("/api/v1/wiki/pages/{id}/ai")
class WikiAiController {
  private static final Logger log = LoggerFactory.getLogger(WikiAiController.class);

  private final WikiAi wikiAi;
  private final AiGateway gateway;
  private final JsonMapper json;

  WikiAiController(WikiAi wikiAi, AiGateway gateway, JsonMapper json) {
    this.wikiAi = wikiAi;
    this.gateway = gateway;
    this.json = json;
  }

  /**
   * @param skill what to do
   * @param scope the selected text, or the whole page (read by the server)
   * @param text the selected text, for the selection scope
   * @param instruction the person's own words, for "edit" and "ask"
   */
  public record WikiAiRequest(
      @Schema(allowableValues = {"improve", "proofread", "reformat", "edit", "explain", "summarise", "actions", "ask", "write"}) String skill,
      @Schema(allowableValues = {"selection", "page"}) String scope,
      @Nullable String text,
      @Nullable String instruction) {}

  @PostMapping
  void run(@PathVariable UUID id, @RequestBody WikiAiRequest body, HttpServletResponse response) throws IOException {
    boolean wholePage = "page".equals(body.scope());
    if (!wholePage && !"selection".equals(body.scope())) {
      throw ApiException.badRequest("unknown_scope", "The scope is the selection or the page.");
    }
    var request = wikiAi.prepare(id, body.skill(), wholePage, body.text(), body.instruction());
    if (!gateway.availability().available()) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ai_not_configured",
          "AI is not set up for this workspace yet. Ask an admin to connect a model.");
    }
    var caller = AiGateway.Caller.current();

    response.setStatus(200);
    response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);
    response.setCharacterEncoding("UTF-8");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("X-Accel-Buffering", "no");
    var out = new Events(response.getOutputStream());
    try {
      var answer = gateway.stream(caller, request, text -> out.send("delta", Map.of("text", text)));
      String text = answer.text().strip();
      if (answer.refused() || text.isEmpty()) {
        out.send("error", Map.of("code", "ai_declined", "message", "The model gave no result for this. Try different text."));
      } else {
        out.send("done", Map.of("text", text));
      }
    } catch (ApiException e) {
      out.send("error", Map.of("code", e.code(), "message", e.getMessage()));
    } catch (RuntimeException e) {
      log.error("Wiki AI failed: {}", e.toString());
      out.send("error", Map.of("code", "ai_failed", "message", "AI could not do this. Try again."));
    }
  }

  /** Writes server-sent events, ignoring writes once the browser has gone. */
  private final class Events {
    private final OutputStream stream;
    private boolean closed;

    Events(OutputStream stream) {
      this.stream = stream;
    }

    void send(String event, Object data) {
      if (closed) return;
      try {
        stream.write(("event: " + event + "\ndata: " + json.writeValueAsString(data) + "\n\n").getBytes(StandardCharsets.UTF_8));
        stream.flush();
      } catch (IOException e) {
        closed = true;
      }
    }
  }
}
