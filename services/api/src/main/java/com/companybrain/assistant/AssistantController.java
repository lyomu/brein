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
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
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
  private final Conversations conversations;
  private final AiGateway gateway;
  private final JsonMapper json;
  private final AssistantActions actions;

  AssistantController(Assistant assistant, Conversations conversations, AiGateway gateway, JsonMapper json, AssistantActions actions) {
    this.actions = actions;
    this.assistant = assistant;
    this.conversations = conversations;
    this.gateway = gateway;
    this.json = json;
  }

  /** @param role who wrote the turn */
  public record AskTurn(@Schema(allowableValues = {"user", "assistant"}) String role, String text) {}

  /**
   * @param history earlier turns of this conversation, oldest first, so a follow-up makes sense
   * @param conversationId a saved conversation of the asker's to add this exchange to; absent starts a new one
   */
  public record AskRequest(String question, @Nullable List<AskTurn> history, @Nullable UUID conversationId) {}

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
    if (body.conversationId() != null) conversations.requireOwned(me.membershipId(), body.conversationId());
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
      boolean grounded = !answer.cited().isEmpty();
      var done = new java.util.LinkedHashMap<String, Object>();
      done.put("text", answer.text());
      done.put("cited", answer.cited());
      done.put("grounded", grounded);
      done.put("conversationId", save(me.membershipId(), body.conversationId(), question, answer, prepared, grounded));
      out.send("done", done);
    } catch (ApiException e) {
      out.send("error", Map.of("code", e.code(), "message", e.getMessage()));
    } catch (RuntimeException e) {
      log.error("Company AI failed: {}", e.toString());
      out.send("error", Map.of("code", "ai_failed", "message", "Company AI could not answer this. Try again."));
    }
  }

  /** Keeps the exchange in the person's history. A failure to save never costs them the answer. */
  @Nullable
  private UUID save(UUID membershipId, @Nullable UUID conversationId, String question, Assistant.Answer answer,
      Assistant.Prepared prepared, boolean grounded) {
    try {
      var cited = prepared.sources().stream().filter(s -> answer.cited().contains(s.number())).toList();
      return conversations.saveExchange(membershipId, conversationId, question, answer.text(), cited, grounded);
    } catch (RuntimeException e) {
      log.error("Could not save a Company AI exchange: {}", e.toString());
      return conversationId;
    }
  }

  /**
   * @param request what the person wants done
   * @param history earlier turns of this conversation, oldest first
   * @param conversationId a saved conversation of the asker's to add this to; absent starts a new one
   */
  public record ActRequest(String request, @Nullable List<AskTurn> history, @Nullable UUID conversationId, @Nullable String contextKind,
      @Nullable String contextId) {}

  /**
   * Asks the AI to do something (AA-2, ADR 0054). Nothing changes here: the reply comes with an
   * approval card when the AI proposed changes, and only approving the card makes them.
   */
  @PostMapping("/act")
  AssistantActions.Outcome act(@RequestBody ActRequest body) {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Company AI is for workspace members.");
    if (!gateway.availability().available()) {
      throw new ApiException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "ai_not_configured",
          "Company AI is not set up for this workspace yet. Ask an admin to connect a model.");
    }
    return actions.act(body.request(), turns(body.history()), body.conversationId(), body.contextKind(), body.contextId());
  }

  /**
   * What the "Ask AI" panel offers on the page the person is on (AA-3): the open record, checked as them, and
   * the changes they could make there. Without kind and id, what works anywhere.
   */
  @GetMapping("/page")
  AssistantActions.PageView page(@org.springframework.web.bind.annotation.RequestParam(required = false) @Nullable String kind,
      @org.springframework.web.bind.annotation.RequestParam(required = false) @Nullable String id) {
    if (!CurrentUser.require().isTenantUser()) throw ApiException.forbidden("Company AI is for workspace members.");
    return actions.page(kind, id);
  }

  @GetMapping("/conversations")
  List<Conversations.AssistantConversationSummary> conversations() {
    return conversations.list(CurrentUser.require().membershipId());
  }

  @GetMapping("/conversations/{id}")
  Conversations.AssistantConversation conversation(@PathVariable UUID id) {
    return conversations.get(CurrentUser.require().membershipId(), id)
        .orElseThrow(() -> ApiException.notFound("That conversation doesn't exist."));
  }

  @DeleteMapping("/conversations/{id}")
  ResponseEntity<Void> deleteConversation(@PathVariable UUID id) {
    if (!conversations.delete(CurrentUser.require().membershipId(), id)) throw ApiException.notFound("That conversation doesn't exist.");
    return ResponseEntity.noContent().build();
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
