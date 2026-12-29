package com.companybrain.assistant;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * A person's Company AI chat history. Every query is limited to the person's own membership, so
 * nobody, an admin included, reads another person's conversations through here. What is kept is
 * what they were told at the time: the question, the answer and the sources it cited.
 */
@Service
class Conversations {
  static final int TITLE_CHARS = 80;
  static final int LIST_LIMIT = 100;
  private static final TypeReference<List<Assistant.AnswerSource>> SOURCES = new TypeReference<>() {};

  private final JdbcClient jdbc;
  private final JsonMapper json;

  Conversations(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  /** A conversation in the list. */
  public record AssistantConversationSummary(UUID id, String title, OffsetDateTime updatedAt) {}

  /**
   * One turn of a saved conversation. {@code sources} are those the answer cites. {@code proposalId}
   * is the approval card an action request made (ADR 0054), so it shows again after a refresh.
   */
  public record AssistantMessage(String role, String text, List<Assistant.AnswerSource> sources, boolean grounded, @Nullable UUID proposalId) {}

  public record AssistantConversation(UUID id, String title, List<AssistantMessage> messages) {}

  /** Throws not-found unless the conversation is this person's. */
  @Transactional(readOnly = true)
  void requireOwned(UUID membershipId, UUID conversationId) {
    boolean owned = jdbc.sql("select count(*) from ai_conversations where id = ? and membership_id = ?")
        .params(conversationId, membershipId).query(Long.class).single() > 0;
    if (!owned) throw ApiException.notFound("That conversation doesn't exist.");
  }

  /**
   * Saves a question and its answer, in a new conversation or at the end of one of this person's.
   * Returns the conversation's id.
   */
  @Transactional
  UUID saveExchange(UUID membershipId, @Nullable UUID conversationId, String question, String answer,
      List<Assistant.AnswerSource> cited, boolean grounded) {
    UUID tenant = TenantContext.require();
    UUID id = conversationId;
    if (id == null) {
      id = UUID.randomUUID();
      jdbc.sql("insert into ai_conversations (id, tenant_id, membership_id, title) values (?, ?, ?, ?)")
          .params(id, tenant, membershipId, title(question)).update();
    } else {
      int touched = jdbc.sql("update ai_conversations set updated_at = now() where id = ? and membership_id = ?")
          .params(id, membershipId).update();
      if (touched == 0) throw ApiException.notFound("That conversation doesn't exist.");
    }
    insert(tenant, id, "user", question, List.of(), false, null);
    insert(tenant, id, "assistant", answer, cited, grounded, null);
    return id;
  }

  /** The conversation an action request belongs to: one of this person's, or a new one named after the request. */
  @Transactional
  UUID ensure(UUID membershipId, @Nullable UUID conversationId, String request) {
    if (conversationId != null) {
      int touched = jdbc.sql("update ai_conversations set updated_at = now() where id = ? and membership_id = ?")
          .params(conversationId, membershipId).update();
      if (touched == 0) throw ApiException.notFound("That conversation doesn't exist.");
      return conversationId;
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into ai_conversations (id, tenant_id, membership_id, title) values (?, ?, ?, ?)")
        .params(id, TenantContext.require(), membershipId, title(request)).update();
    return id;
  }

  /** Saves an action request and the reply, with the approval card it made, if any. */
  @Transactional
  void saveAction(UUID conversationId, String request, String reply, @Nullable UUID proposalId) {
    UUID tenant = TenantContext.require();
    insert(tenant, conversationId, "user", request, List.of(), false, null);
    insert(tenant, conversationId, "assistant", reply, List.of(), false, proposalId);
  }

  private void insert(UUID tenant, UUID conversationId, String role, String body, List<Assistant.AnswerSource> sources, boolean grounded,
      @Nullable UUID proposalId) {
    jdbc.sql("""
            insert into ai_messages (id, tenant_id, conversation_id, role, body, sources, grounded, proposal_id)
            values (?, ?, ?, ?, ?, cast(? as jsonb), ?, ?)""")
        .params(UUID.randomUUID(), tenant, conversationId, role, body, json.writeValueAsString(sources), grounded, proposalId).update();
  }

  @Transactional(readOnly = true)
  List<AssistantConversationSummary> list(UUID membershipId) {
    return jdbc.sql("""
            select id, title, updated_at from ai_conversations where membership_id = ?
            order by updated_at desc limit ?""")
        .params(membershipId, LIST_LIMIT)
        .query((rs, n) -> new AssistantConversationSummary(rs.getObject(1, UUID.class), rs.getString(2),
            rs.getObject(3, OffsetDateTime.class)))
        .list();
  }

  @Transactional(readOnly = true)
  Optional<AssistantConversation> get(UUID membershipId, UUID conversationId) {
    var title = jdbc.sql("select title from ai_conversations where id = ? and membership_id = ?")
        .params(conversationId, membershipId).query(String.class).optional();
    if (title.isEmpty()) return Optional.empty();
    var messages = jdbc.sql("select role, body, sources::text, grounded, proposal_id from ai_messages where conversation_id = ? order by seq")
        .param(conversationId)
        .query((rs, n) -> new AssistantMessage(rs.getString(1), rs.getString(2), json.readValue(rs.getString(3), SOURCES), rs.getBoolean(4),
            rs.getObject(5, UUID.class)))
        .list();
    return Optional.of(new AssistantConversation(conversationId, title.get(), messages));
  }

  @Transactional
  boolean delete(UUID membershipId, UUID conversationId) {
    return jdbc.sql("delete from ai_conversations where id = ? and membership_id = ?")
        .params(conversationId, membershipId).update() > 0;
  }

  /** The first question, tidied, as the conversation's name. */
  static String title(String question) {
    String flat = question.strip().replaceAll("\\s+", " ");
    return flat.length() <= TITLE_CHARS ? flat : flat.substring(0, TITLE_CHARS - 1).stripTrailing() + "…";
  }
}
