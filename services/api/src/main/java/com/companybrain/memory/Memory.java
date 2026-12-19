package com.companybrain.memory;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.chat.Chat;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the company has deliberately written down. Who may read an entry follows its scope: the
 * whole workspace, one team, or only the person who wrote it. Expired entries are invisible. The
 * same filter applies to listing, searching and {@link #recall}, which the AI will use, so what a
 * person cannot read can never be retrieved for them.
 */
@Service
@Transactional
public class Memory {
  static final Set<String> KINDS = Set.of("explicit", "operational", "conversational", "procedural", "historical");

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final AuditLog audit;
  private final Chat chat;

  Memory(JdbcClient jdbc, PermissionService permissions, AuditLog audit, Chat chat) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.audit = audit;
    this.chat = chat;
  }

  public record Source(@Nullable String type, @Nullable UUID id, @Nullable String label) {}

  public record Revision(UUID id, String title, String body, String note, String changedByName, Instant changedAt) {}

  public record MemoryEntry(UUID id, @Schema(allowableValues = {"explicit", "operational", "conversational", "procedural", "historical"}) String kind,
      String title, String body, @Schema(allowableValues = {"workspace", "team", "private"}) String scope, @Nullable UUID teamId, @Nullable String teamName,
      Source source, UUID createdById, String createdByName, Instant createdAt, Instant updatedAt, @Nullable Instant expiresAt, boolean canEdit,
      List<Revision> revisions) {}

  private UUID me() {
    var user = CurrentUser.require();
    UUID id = user.membershipId();
    if (!permissions.tenantPermissions(Principal.membership(id)).contains(Permissions.MEMBERS_VIEW)) throw ApiException.forbidden("Memory is for workspace members.");
    return id;
  }

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  private static final String VISIBLE = """
      (m.expires_at is null or m.expires_at > now()) and (
        m.scope = 'workspace'
        or (m.scope = 'private' and m.created_by = :me)
        or (m.scope = 'team' and exists (select 1 from team_members tm where tm.team_id = m.team_id and tm.membership_id = :me)))""";

  private static final String SELECT = """
      select m.id, m.kind, m.title, m.body, m.scope, m.team_id, t.name, m.source_type, m.source_id, m.source_label, m.created_by, u.name,
             m.created_at, m.updated_at, m.expires_at
      from memories m join memberships ms on ms.id = m.created_by join users u on u.id = ms.user_id
      left join teams t on t.id = m.team_id""";

  private MemoryEntry entry(java.sql.ResultSet rs, UUID me, boolean manages, boolean withRevisions) throws java.sql.SQLException {
    UUID id = rs.getObject(1, UUID.class);
    String scope = rs.getString(5);
    UUID by = rs.getObject(11, UUID.class);
    boolean canEdit = scope.equals("private") ? by.equals(me) : by.equals(me) || manages;
    var exp = rs.getObject(15, OffsetDateTime.class);
    return new MemoryEntry(id, rs.getString(2), rs.getString(3), rs.getString(4), scope, rs.getObject(6, UUID.class), rs.getString(7),
        new Source(rs.getString(8), rs.getObject(9, UUID.class), rs.getString(10)), by, rs.getString(12), rs.getObject(13, OffsetDateTime.class).toInstant(),
        rs.getObject(14, OffsetDateTime.class).toInstant(), exp == null ? null : exp.toInstant(), canEdit,
        withRevisions && canEdit ? revisions(id) : List.of());
  }

  private List<Revision> revisions(UUID id) {
    return jdbc.sql("""
            select r.id, r.title, r.body, r.note, u.name, r.changed_at from memory_revisions r
            join memberships ms on ms.id = r.changed_by join users u on u.id = ms.user_id where r.memory_id = ? order by r.changed_at desc""")
        .param(id).query((rs, n) -> new Revision(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getObject(6, OffsetDateTime.class).toInstant())).list();
  }

  @Transactional(readOnly = true)
  public List<MemoryEntry> list(@Nullable String kind, @Nullable String q) {
    UUID me = me();
    boolean manages = manages(me);
    String query = q == null ? "" : q.trim();
    return jdbc.sql(SELECT + "\n where " + VISIBLE + " and (cast(:kind as text) is null or m.kind = cast(:kind as text))"
            + " and (:q = '' or m.document @@ plainto_tsquery('simple', :q)) order by m.updated_at desc limit 200")
        .param("me", me).param("kind", kind).param("q", query).query((rs, n) -> entry(rs, me, manages, false)).list();
  }

  /** The best few entries for a question, source attached. Same visibility as {@link #list}. For the AI's context engine. */
  @Transactional(readOnly = true)
  public List<MemoryEntry> recall(String q, int limit) {
    UUID me = me();
    boolean manages = manages(me);
    String query = q == null ? "" : q.trim();
    if (query.length() < 2) return List.of();
    return jdbc.sql(SELECT + "\n where " + VISIBLE + " and m.document @@ plainto_tsquery('simple', :q) order by ts_rank(m.document, plainto_tsquery('simple', :q)) desc limit :n")
        .param("me", me).param("q", query).param("n", Math.max(1, Math.min(limit, 20))).query((rs, n) -> entry(rs, me, manages, false)).list();
  }

  /** Entries matching any of the words (for a question), with the same visibility as {@link #list}. */
  @Transactional(readOnly = true)
  public List<MemoryEntry> recallAny(List<String> words, int limit) {
    UUID me = me();
    boolean manages = manages(me);
    if (words.isEmpty()) return List.of();
    String any = String.join(" | ", words);
    return jdbc.sql(SELECT + "\n where " + VISIBLE + " and m.document @@ to_tsquery('simple', :q) order by ts_rank(m.document, to_tsquery('simple', :q)) desc limit :n")
        .param("me", me).param("q", any).param("n", Math.max(1, Math.min(limit, 20))).query((rs, n) -> entry(rs, me, manages, false)).list();
  }

  @Transactional(readOnly = true)
  public MemoryEntry get(UUID id) {
    UUID me = me();
    boolean manages = manages(me);
    return jdbc.sql(SELECT + "\n where m.id = :id and " + VISIBLE).param("id", id).param("me", me)
        .query((rs, n) -> entry(rs, me, manages, true)).optional().orElseThrow(() -> ApiException.notFound("Memory not found."));
  }

  public MemoryEntry create(String kind, String title, String body, String scope, @Nullable UUID teamId, @Nullable String sourceType, @Nullable UUID sourceId,
      @Nullable String sourceLabel, @Nullable Instant expiresAt) {
    UUID me = me();
    if (!KINDS.contains(kind)) throw ApiException.badRequest("bad_kind", "Choose a kind of memory.");
    String t = title == null ? "" : title.trim();
    String b = body == null ? "" : body.trim();
    if (t.isEmpty() || t.length() > 200) throw ApiException.badRequest("bad_title", "A title is 1 to 200 characters.");
    if (b.isEmpty() || b.length() > 5000) throw ApiException.badRequest("bad_body", "The text is 1 to 5000 characters.");
    if (!Set.of("workspace", "team", "private").contains(scope)) throw ApiException.badRequest("bad_scope", "Choose who can see this.");
    if (scope.equals("team")) {
      if (teamId == null) throw ApiException.badRequest("bad_team", "Choose a team.");
      boolean inTeam = jdbc.sql("select count(*) from team_members where team_id = ? and membership_id = ?").params(teamId, me).query(Integer.class).single() > 0;
      if (!inTeam && !manages(me)) throw ApiException.forbidden("You can share with a team only if you are in it.");
    } else {
      teamId = null;
    }
    if (scope.equals("workspace") && !manages(me)) throw ApiException.forbidden("Only a manager can share a memory with the whole workspace.");
    if (kind.equals("conversational")) {
      // Chat is never copied in. A person writes the entry and points at a message they can read.
      if (!"chat_message".equals(sourceType) || sourceId == null) throw ApiException.badRequest("source_required", "A conversational memory points at the message it came from.");
      if (!chat.canSee(sourceId)) throw ApiException.forbidden("You can only remember something from a conversation you can read.");
      if (scope.equals("workspace")) throw ApiException.badRequest("scope_too_wide", "A memory from a conversation stays private or with a team.");
    }
    if (sourceType != null && !Set.of("task", "project", "page", "meeting", "decision", "chat_message", "other").contains(sourceType)) {
      throw ApiException.badRequest("bad_source", "Unknown source.");
    }
    UUID id = UUID.randomUUID();
    jdbc.sql("""
            insert into memories (id, tenant_id, kind, title, body, scope, team_id, source_type, source_id, source_label, created_by, expires_at)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), kind, t, b, scope, teamId, sourceType, sourceId, sourceLabel == null || sourceLabel.isBlank() ? null : sourceLabel.trim(), me,
            expiresAt == null ? null : OffsetDateTime.ofInstant(expiresAt, ZoneOffset.UTC)).update();
    audit.record("memory.created", "memory", id, Map.of("kind", kind, "scope", scope));
    return get(id);
  }

  /** A correction keeps the old text, with a note saying why. */
  public MemoryEntry correct(UUID id, @Nullable String title, @Nullable String body, @Nullable String note, @Nullable Instant expiresAt, boolean clearExpiry) {
    UUID me = me();
    var current = get(id);
    if (!current.canEdit()) throw ApiException.forbidden("Only the person who wrote this, or a manager, can change it.");
    String t = title == null ? current.title() : title.trim();
    String b = body == null ? current.body() : body.trim();
    if (t.isEmpty() || t.length() > 200) throw ApiException.badRequest("bad_title", "A title is 1 to 200 characters.");
    if (b.isEmpty() || b.length() > 5000) throw ApiException.badRequest("bad_body", "The text is 1 to 5000 characters.");
    if (!t.equals(current.title()) || !b.equals(current.body())) {
      String why = note == null ? "" : note.trim();
      if (why.isEmpty()) throw ApiException.badRequest("note_required", "Say why you are correcting it.");
      if (why.length() > 300) throw ApiException.badRequest("note_too_long", "Keep the reason under 300 characters.");
      jdbc.sql("insert into memory_revisions (id, tenant_id, memory_id, title, body, note, changed_by) values (?, ?, ?, ?, ?, ?, ?)")
          .params(UUID.randomUUID(), TenantContext.require(), id, current.title(), current.body(), why, me).update();
    }
    jdbc.sql("""
            update memories set title = ?, body = ?, updated_at = now(),
              expires_at = case when ? then null when cast(? as timestamptz) is not null then cast(? as timestamptz) else expires_at end where id = ?""")
        .params(t, b, clearExpiry, expiresAt == null ? null : OffsetDateTime.ofInstant(expiresAt, ZoneOffset.UTC), expiresAt == null ? null : OffsetDateTime.ofInstant(expiresAt, ZoneOffset.UTC), id).update();
    audit.record("memory.corrected", "memory", id, Map.of());
    return get(id);
  }

  /** Real deletion: the entry and its history are gone. The audit log keeps that it happened, never the text. */
  public void delete(UUID id) {
    var current = get(id);
    if (!current.canEdit()) throw ApiException.forbidden("Only the person who wrote this, or a manager, can delete it.");
    jdbc.sql("delete from memories where id = ?").param(id).update();
    audit.record("memory.deleted", "memory", id, Map.of("kind", current.kind(), "scope", current.scope()));
  }
}
