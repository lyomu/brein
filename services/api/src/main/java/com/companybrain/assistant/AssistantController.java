package com.companybrain.assistant;

import com.companybrain.access.Principal;
import com.companybrain.ai.AiGateway;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;

/**
 * Ask Company AI a question. The answer streams back as server-sent events (ADR 0015):
 * {@code sources} (what was found, before the model starts), {@code delta} (pieces of the answer),
 * then {@code done} (which sources the answer cites) or {@code error}. The request is served on its
 * own thread from start to finish, so the signed-in person and workspace stay in force throughout.
 */
@RestController
@RequestMapping("/api/v1/assistant")
class AssistantController {
  private static final Logger log = LoggerFactory.getLogger(AssistantController.class);
  static final int MAX_QUESTION = 2_000;
  static final int MAX_TURNS = 10;
  static final int MAX_TURN_CHARS = 4_000;

  private final Assistant assistant;
  private final AiGateway gateway;
  private final JsonMapper json;

  AssistantController(Assistant assistant, AiGateway gateway, JsonMapper json) {
    this.assistant = assistant;
    this.gateway = gateway;
    this.json = json;
  }

  /** @param role who wrote the turn */
  public record AskTurn(@Schema(allowableValues = {"user", "assistant"}) String role, String text) {}

  /** @param history earlier turns of this conversation, oldest first, so a follow-up makes sense */
  public record AskRequest(String question, @Nullable List<AskTurn> history) {}

  @PostMapping("/ask")
  void ask(@RequestBody AskRequest body, HttpServletResponse response) throws IOException {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Company AI is for workspace members.");
    String question = body.question() == null ? "" : body.question().strip();
    if (question.isEmpty()) throw ApiException.badRequest("empty_question", "Ask a question.");
    if (question.length() > MAX_QUESTION) {
      throw ApiException.badRequest("question_too_long", "Keep the question under " + MAX_QUESTION + " characters.");
    }
    var history = turns(body.history());
    if (!gateway.availability().available()) {
      throw new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "ai_not_configured",
          "Company AI is not set up for this workspace yet. Ask an admin to connect a model.");
    }

    // Find what this person may read first, before the response starts, so a failure here is an
    // ordinary error. Only then does anything reach a model.
    var prepared = assistant.prepare(Principal.membership(me.membershipId()), question, history);
    var caller = AiGateway.Caller.current();

    response.setStatus(200);
    response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);
    response.setCharacterEncoding("UTF-8");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("X-Accel-Buffering", "no");
    var out = new Events(response.getOutputStream());
    out.send("sources", Map.of("sources", prepared.sources()));
    try {
      var answer = assistant.answer(caller, prepared, text -> out.send("delta", Map.of("text", text)));
      out.send("done", Map.of("text", answer.text(), "cited", answer.cited(), "grounded", !answer.cited().isEmpty()));
    } catch (ApiException e) {
      out.send("error", Map.of("code", e.code(), "message", e.getMessage()));
    } catch (RuntimeException e) {
      log.error("Company AI failed: {}", e.toString());
      out.send("error", Map.of("code", "ai_failed", "message", "Company AI could not answer this. Try again."));
    }
  }

  private static List<Assistant.Turn> turns(@Nullable List<AskTurn> history) {
    if (history == null || history.isEmpty()) return List.of();
    if (history.size() > MAX_TURNS) throw ApiException.badRequest("history_too_long", "That conversation is too long. Start a new one.");
    var out = new ArrayList<Assistant.Turn>();
    for (var turn : history) {
      String text = turn.text() == null ? "" : turn.text().strip();
      if (!"user".equals(turn.role()) && !"assistant".equals(turn.role())) {
        throw ApiException.badRequest("invalid_turn", "Each turn is from the user or the assistant.");
      }
      if (text.length() > MAX_TURN_CHARS) throw ApiException.badRequest("history_too_long", "A turn in that conversation is too long.");
      if (!text.isEmpty()) out.add(new Assistant.Turn("assistant".equals(turn.role()), text));
    }
    return out;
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
        closed = true; // the person closed the page; the answer is still metered
      }
    }
  }
}
