package com.companybrain.chat;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.audit.AuditLog;
import com.companybrain.events.Outbox;
import com.companybrain.notifications.NotificationType;
import com.companybrain.notifications.Notifications;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.TenantContext;
import com.companybrain.storage.ObjectStore;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Channels, groups and direct messages. A public channel is open to every member; a private
 * channel, a group and a direct message are open only to the people in them, and to everyone else
 * they do not exist (404). Search, files and the live room all go through the same check.
 */
@Service
@Transactional
public class Chat {
  static final int MAX_FILE = 10 * 1024 * 1024;
  private static final int MAX_GROUP = 20;

  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final Outbox outbox;
  private final Notifications notifications;
  private final AuditLog audit;
  private final ObjectStore store;
  private final TransactionTemplate tx;
  private final com.companybrain.tenancy.Entitlements entitlements;

  Chat(JdbcClient jdbc, PermissionService permissions, Outbox outbox, Notifications notifications, AuditLog audit, ObjectStore store,
      PlatformTransactionManager txManager, com.companybrain.tenancy.Entitlements entitlements) {
    this.entitlements = entitlements;
    this.store = store;
    this.tx = new TransactionTemplate(txManager);
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.outbox = outbox;
    this.notifications = notifications;
    this.audit = audit;
  }

  // ---- views --------------------------------------------------------------------------------

  public record Person(UUID id, String name) {}

  public record ChannelView(UUID id, @Schema(allowableValues = {"channel", "group", "dm"}) String kind, String name, String topic,
      boolean isPrivate, boolean announcement, boolean archived, boolean joined, boolean admin, boolean muted, int unread,
      @Nullable Instant lastMessageAt, boolean canPost, List<Person> members) {}

  public record ReactionView(String emoji, int count, boolean mine, List<String> names) {}

  public record FileView(UUID id, String name, String contentType, int size) {}

  public record MessageView(UUID id, UUID channelId, UUID authorId, String authorName, @Nullable UUID parentId, String body,
      boolean deleted, @Nullable Instant editedAt, Instant createdAt, int replyCount, @Nullable Instant lastReplyAt,
      List<ReactionView> reactions, List<FileView> files, boolean canEdit, boolean canDelete) {}

  public record Hit(UUID messageId, UUID channelId, String channelName, String kind, String authorName, String snippet, Instant createdAt,
      @Nullable UUID parentId) {}

  public record ThreadSummary(MessageView root, UUID channelId, String channelName, String kind) {}

  public record FileData(String name, String contentType, byte[] bytes) {}

  // ---- access -------------------------------------------------------------------------------

  private UUID me() {
    var user = CurrentUser.require();
    UUID id = user.membershipId();
    if (!permissions.tenantPermissions(Principal.membership(id)).contains(Permissions.MEMBERS_VIEW)) throw ApiException.forbidden("Chat is for workspace members.");
    return id;
  }

  private boolean manages(UUID me) {
    return permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.ORG_MANAGE);
  }

  private record Access(UUID id, String kind, boolean isPrivate, boolean announcement, boolean archived, boolean member, boolean admin) {}

  /** What the person may do in a channel. Not found for a private channel they are not in. */
  private Access access(UUID channelId, UUID me) {
    var a = jdbc.sql("""
            select c.id, c.kind, c.is_private, c.announcement, c.archived_at is not null, m.membership_id is not null, coalesce(m.role = 'admin', false)
            from chat_channels c
            left join chat_members m on m.channel_id = c.id and m.membership_id = ?
            where c.id = ?""")
        .params(me, channelId)
        .query((rs, n) -> new Access(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getBoolean(4), rs.getBoolean(5),
            rs.getBoolean(6), rs.getBoolean(7)))
        .optional().orElseThrow(() -> ApiException.notFound("Channel not found."));
    if (a.isPrivate() && !a.member()) throw ApiException.notFound("Channel not found.");
    return a;
  }

  private boolean canPost(Access a, UUID me) {
    if (a.archived()) return false;
    if (a.announcement()) return a.admin() || manages(me);
    return true;
  }

  /** The caller may open this channel's live room (typing, who is here): members, or anyone for a public channel. */
  public UUID requireOpen(UUID channelId) {
    UUID me = me();
    access(channelId, me);
    return channelId;
  }

  // ---- channels -----------------------------------------------------------------------------

  private static final String CHANNEL_SELECT = """
      select c.id, c.kind, c.name, c.topic, c.is_private, c.announcement, c.archived_at is not null,
             m.membership_id is not null, coalesce(m.role = 'admin', false), coalesce(m.muted, false),
             (select count(*) from chat_messages x where x.channel_id = c.id and x.deleted_at is null and x.author_id <> :me
                and x.created_at > coalesce(m.last_read_at, now())),
             (select max(x.created_at) from chat_messages x where x.channel_id = c.id and x.deleted_at is null), c.dm_key
      from chat_channels c
      left join chat_members m on m.channel_id = c.id and m.membership_id = :me""";

  private record ChannelRow(UUID id, String kind, String name, String topic, boolean priv, boolean announcement, boolean archived,
      boolean joined, boolean admin, boolean muted, int unread, Instant last) {}

  private ChannelRow channelRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    var last = rs.getObject(12, OffsetDateTime.class);
    return new ChannelRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5), rs.getBoolean(6),
        rs.getBoolean(7), rs.getBoolean(8), rs.getBoolean(9), rs.getBoolean(10), rs.getInt(11), last == null ? null : last.toInstant());
  }

  private List<Person> membersOf(UUID channelId) {
    return jdbc.sql("""
            select m.membership_id, u.name from chat_members m
            join memberships ms on ms.id = m.membership_id join users u on u.id = ms.user_id
            where m.channel_id = ? order by u.name""")
        .param(channelId).query((rs, n) -> new Person(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  /** One conversation. {@code everyone} also lists who is in a channel, which the list of all channels leaves out. */
  private ChannelView view(ChannelRow r, UUID me, boolean manages, boolean everyone) {
    var members = r.kind().equals("channel") && !everyone ? List.<Person>of() : membersOf(r.id());
    String name = r.name();
    if (r.kind().equals("dm")) {
      name = members.stream().filter(p -> !p.id().equals(me)).map(Person::name).findFirst().orElse("Direct message");
    } else if (r.kind().equals("group") && name.isBlank()) {
      name = String.join(", ", members.stream().filter(p -> !p.id().equals(me)).map(Person::name).toList());
    }
    boolean canPost = !r.archived() && (!r.announcement() || r.admin() || manages) && (r.joined() || !r.priv());
    return new ChannelView(r.id(), r.kind(), name, r.topic(), r.priv(), r.announcement(), r.archived(), r.joined(), r.admin(), r.muted(),
        r.unread(), r.last(), canPost, members);
  }

  @Transactional(readOnly = true)
  public List<ChannelView> channels() {
    UUID me = me();
    boolean manages = manages(me);
    var rows = jdbc.sql(CHANNEL_SELECT + """

            where (m.membership_id is not null or not c.is_private) and (c.archived_at is null or m.membership_id is not null)
            order by c.kind, lower(c.name)""")
        .param("me", me).query((rs, n) -> channelRow(rs)).list();
    return rows.stream().map(r -> view(r, me, manages, false)).toList();
  }

  @Transactional(readOnly = true)
  public ChannelView channel(UUID id) {
    UUID me = me();
    access(id, me);
    return jdbc.sql(CHANNEL_SELECT + "\n where c.id = :id").param("me", me).param("id", id)
        .query((rs, n) -> channelRow(rs)).optional().map(r -> view(r, me, manages(me), true)).orElseThrow();
  }

  public ChannelView create(String name, @Nullable String topic, boolean isPrivate, boolean announcement, @Nullable Collection<UUID> memberIds) {
    UUID me = me();
    String clean = name == null ? "" : name.trim();
    if (clean.isEmpty() || clean.length() > 80) throw ApiException.badRequest("invalid_name", "Give the channel a name of up to 80 characters.");
    if (announcement && !manages(me)) throw ApiException.forbidden("Only people who manage the workspace can make an announcement channel.");
    var exists = jdbc.sql("select count(*) from chat_channels where lower(name) = lower(?) and kind = 'channel' and archived_at is null")
        .param(clean).query(Integer.class).single();
    if (exists > 0) throw ApiException.conflict("channel_exists", "A channel with that name already exists.");
    UUID id = UUID.randomUUID();
    insertChannel(id, "channel", clean, topic == null ? "" : topic.trim(), isPrivate, announcement, null, me);
    addMember(id, me, "admin");
    if (memberIds != null) for (UUID other : new LinkedHashSet<>(memberIds)) if (!other.equals(me) && isMember(other)) addMember(id, other, "member");
    audit.record("chat.channel_created", "chat_channel", id, Map.of("name", clean, "private", isPrivate));
    return channel(id);
  }

  public ChannelView openDm(UUID other) {
    UUID me = me();
    if (other.equals(me)) throw ApiException.badRequest("invalid_dm", "Pick someone else.");
    if (!isMember(other)) throw ApiException.notFound("Person not found.");
    String key = me.compareTo(other) < 0 ? me + ":" + other : other + ":" + me;
    var existing = jdbc.sql("select id from chat_channels where dm_key = ?").param(key).query(UUID.class).optional();
    if (existing.isPresent()) return channel(existing.get());
    UUID id = UUID.randomUUID();
    insertChannel(id, "dm", "", "", true, false, key, me);
    addMember(id, me, "member");
    addMember(id, other, "member");
    return channel(id);
  }

  public ChannelView createGroup(@Nullable String name, Collection<UUID> memberIds) {
    UUID me = me();
    var people = new LinkedHashSet<>(memberIds);
    people.remove(me);
    if (people.isEmpty()) throw ApiException.badRequest("invalid_group", "Pick at least one other person.");
    if (people.size() + 1 > MAX_GROUP) throw ApiException.badRequest("group_too_big", "A group holds up to " + MAX_GROUP + " people.");
    for (UUID p : people) if (!isMember(p)) throw ApiException.notFound("Person not found.");
    UUID id = UUID.randomUUID();
    insertChannel(id, "group", name == null ? "" : name.trim(), "", true, false, null, me);
    addMember(id, me, "admin");
    for (UUID p : people) addMember(id, p, "member");
    return channel(id);
  }

  public ChannelView join(UUID id) {
    UUID me = me();
    var a = access(id, me);
    if (a.isPrivate()) throw ApiException.forbidden("This channel is invite-only.");
    if (a.archived()) throw ApiException.conflict("archived", "This channel is archived.");
    if (!a.member()) addMember(id, me, "member");
    return channel(id);
  }

  public void leave(UUID id) {
    UUID me = me();
    var a = access(id, me);
    if (a.kind().equals("dm")) throw ApiException.badRequest("invalid_leave", "You can't leave a direct message.");
    jdbc.sql("delete from chat_members where channel_id = ? and membership_id = ?").params(id, me).update();
  }

  public ChannelView addMembers(UUID id, Collection<UUID> ids) {
    UUID me = me();
    var a = access(id, me);
    if (a.kind().equals("dm")) throw ApiException.badRequest("invalid_add", "A direct message has two people.");
    if (!a.admin() && !manages(me)) throw ApiException.forbidden("Only a channel admin can add people.");
    for (UUID p : new LinkedHashSet<>(ids)) {
      if (!isMember(p)) throw ApiException.notFound("Person not found.");
      boolean there = jdbc.sql("select count(*) from chat_members where channel_id = ? and membership_id = ?").params(id, p).query(Integer.class).single() > 0;
      if (!there) addMember(id, p, "member");
    }
    return channel(id);
  }

  public ChannelView update(UUID id, @Nullable String name, @Nullable String topic, @Nullable Boolean announcement, @Nullable Boolean archived, @Nullable Boolean muted) {
    UUID me = me();
    var a = access(id, me);
    if (muted != null && a.member()) jdbc.sql("update chat_members set muted = ? where channel_id = ? and membership_id = ?").params(muted, id, me).update();
    boolean touchesChannel = name != null || topic != null || announcement != null || archived != null;
    if (touchesChannel) {
      if (!a.admin() && !manages(me)) throw ApiException.forbidden("Only a channel admin can change the channel.");
      if (a.kind().equals("dm")) throw ApiException.badRequest("invalid_update", "A direct message has no settings.");
      if (announcement != null && announcement && !manages(me)) throw ApiException.forbidden("Only people who manage the workspace can make an announcement channel.");
      if (name != null) {
        String clean = name.trim();
        if (clean.isEmpty() || clean.length() > 80) throw ApiException.badRequest("invalid_name", "Give the channel a name of up to 80 characters.");
        if (a.kind().equals("channel")) {
          var clash = jdbc.sql("select count(*) from chat_channels where lower(name) = lower(?) and kind = 'channel' and archived_at is null and id <> ?")
              .params(clean, id).query(Integer.class).single();
          if (clash > 0) throw ApiException.conflict("channel_exists", "A channel with that name already exists.");
        }
        jdbc.sql("update chat_channels set name = ? where id = ?").params(clean, id).update();
      }
      if (topic != null) jdbc.sql("update chat_channels set topic = ? where id = ?").params(topic.trim(), id).update();
      if (announcement != null) jdbc.sql("update chat_channels set announcement = ? where id = ?").params(announcement, id).update();
      if (archived != null) {
        jdbc.sql("update chat_channels set archived_at = case when ? then coalesce(archived_at, now()) else null end where id = ?").params(archived, id).update();
        audit.record(archived ? "chat.channel_archived" : "chat.channel_restored", "chat_channel", id, Map.of());
      }
    }
    return channel(id);
  }

  public void markRead(UUID id) {
    UUID me = me();
    access(id, me);
    jdbc.sql("update chat_members set last_read_at = now() where channel_id = ? and membership_id = ?").params(id, me).update();
  }

  private void insertChannel(UUID id, String kind, String name, String topic, boolean priv, boolean announcement, @Nullable String dmKey, UUID by) {
    jdbc.sql("""
            insert into chat_channels (id, tenant_id, kind, name, topic, is_private, announcement, dm_key, created_by)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
        .params(id, TenantContext.require(), kind, name, topic, priv, announcement, dmKey, by).update();
  }

  private void addMember(UUID channelId, UUID person, String role) {
    jdbc.sql("insert into chat_members (tenant_id, channel_id, membership_id, role) values (?, ?, ?, ?) on conflict do nothing")
        .params(TenantContext.require(), channelId, person, role).update();
  }

  private boolean isMember(UUID person) {
    boolean active = jdbc.sql("select count(*) from memberships where id = ? and status = 'active'").param(person).query(Integer.class).single() > 0;
    return active && permissions.tenantPermissions(Principal.membership(person)).contains(Permissions.MEMBERS_VIEW);
  }

  // ---- messages -----------------------------------------------------------------------------

  private record MsgRow(UUID id, UUID channelId, UUID authorId, String authorName, UUID parentId, String body, Instant deletedAt, Instant editedAt,
      Instant createdAt, int replies, Instant lastReply) {}

  private static final String MSG_SELECT = """
      select x.id, x.channel_id, x.author_id, u.name, x.parent_id, x.body, x.deleted_at, x.edited_at, x.created_at,
             (select count(*) from chat_messages r where r.parent_id = x.id and r.deleted_at is null),
             (select max(r.created_at) from chat_messages r where r.parent_id = x.id and r.deleted_at is null)
      from chat_messages x join memberships ms on ms.id = x.author_id join users u on u.id = ms.user_id""";

  private static Instant instant(java.sql.ResultSet rs, int col) throws java.sql.SQLException {
    var t = rs.getObject(col, OffsetDateTime.class);
    return t == null ? null : t.toInstant();
  }

  private static MsgRow msgRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new MsgRow(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, UUID.class),
        rs.getString(6), instant(rs, 7), instant(rs, 8), instant(rs, 9), rs.getInt(10), instant(rs, 11));
  }

  private List<MessageView> views(List<MsgRow> rows, UUID me, boolean manages, Set<UUID> adminOf) {
    if (rows.isEmpty()) return List.of();
    var ids = rows.stream().map(MsgRow::id).toList();
    var reactions = new HashMap<UUID, Map<String, List<Person>>>();
    jdbc.sql("""
            select r.message_id, r.emoji, r.membership_id, u.name from chat_reactions r
            join memberships ms on ms.id = r.membership_id join users u on u.id = ms.user_id
            where r.message_id in (:ids) order by r.created_at""")
        .param("ids", ids)
        .query((rs, n) -> {
          reactions.computeIfAbsent(rs.getObject(1, UUID.class), k -> new LinkedHashMap<>())
              .computeIfAbsent(rs.getString(2), k -> new ArrayList<>()).add(new Person(rs.getObject(3, UUID.class), rs.getString(4)));
          return 0;
        }).list();
    var files = new HashMap<UUID, List<FileView>>();
    jdbc.sql("select message_id, id, name, content_type, size from chat_files where message_id in (:ids) order by created_at")
        .param("ids", ids)
        .query((rs, n) -> {
          files.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
              .add(new FileView(rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getInt(5)));
          return 0;
        }).list();
    var out = new ArrayList<MessageView>();
    for (var r : rows) {
      boolean deleted = r.deletedAt() != null;
      var rx = new ArrayList<ReactionView>();
      if (!deleted) {
        reactions.getOrDefault(r.id(), Map.of()).forEach((emoji, people) -> rx.add(new ReactionView(emoji, people.size(),
            people.stream().anyMatch(p -> p.id().equals(me)), people.stream().map(Person::name).toList())));
      }
      boolean mine = r.authorId().equals(me);
      out.add(new MessageView(r.id(), r.channelId(), r.authorId(), r.authorName(), r.parentId(), deleted ? "" : r.body(), deleted, r.editedAt(),
          r.createdAt(), r.replies(), r.lastReply(), rx, deleted ? List.of() : files.getOrDefault(r.id(), List.of()), mine && !deleted,
          !deleted && (mine || manages || adminOf.contains(r.channelId()))));
    }
    return out;
  }

  private Set<UUID> adminChannels(UUID me) {
    return new LinkedHashSet<>(jdbc.sql("select channel_id from chat_members where membership_id = ? and role = 'admin'").param(me).query(UUID.class).list());
  }

  @Transactional(readOnly = true)
  public List<MessageView> messages(UUID channelId, @Nullable Instant before, int limit) {
    UUID me = me();
    access(channelId, me);
    int n = Math.max(1, Math.min(limit, 100));
    var rows = jdbc.sql(MSG_SELECT + """

            where x.channel_id = :c and x.parent_id is null and (cast(:before as timestamptz) is null or x.created_at < cast(:before as timestamptz))
            order by x.created_at desc limit :n""")
        .param("c", channelId).param("before", before == null ? null : OffsetDateTime.ofInstant(before, ZoneOffset.UTC)).param("n", n)
        .query((rs, i) -> msgRow(rs)).list();
    var asc = new ArrayList<>(rows);
    java.util.Collections.reverse(asc);
    return views(asc, me, manages(me), adminChannels(me));
  }

  @Transactional(readOnly = true)
  public List<MessageView> thread(UUID rootId) {
    UUID me = me();
    var root = jdbc.sql(MSG_SELECT + "\n where x.id = ?").param(rootId).query((rs, i) -> msgRow(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("Message not found."));
    access(root.channelId(), me);
    var rows = new ArrayList<MsgRow>();
    rows.add(root);
    rows.addAll(jdbc.sql(MSG_SELECT + "\n where x.parent_id = ? order by x.created_at").param(rootId).query((rs, i) -> msgRow(rs)).list());
    return views(rows, me, manages(me), adminChannels(me));
  }

  @Transactional(readOnly = true)
  public List<ThreadSummary> myThreads() {
    UUID me = me();
    var rows = jdbc.sql(MSG_SELECT + """

            where x.parent_id is null and x.deleted_at is null
              and exists (select 1 from chat_members cm where cm.channel_id = x.channel_id and cm.membership_id = :me)
              and (x.author_id = :me or exists (select 1 from chat_messages r where r.parent_id = x.id and r.author_id = :me))
              and exists (select 1 from chat_messages r where r.parent_id = x.id and r.deleted_at is null)
            order by (select max(r.created_at) from chat_messages r where r.parent_id = x.id) desc limit 50""")
        .param("me", me).query((rs, i) -> msgRow(rs)).list();
    var views = views(rows, me, manages(me), adminChannels(me));
    var out = new ArrayList<ThreadSummary>();
    for (var v : views) {
      var c = jdbc.sql("select name, kind from chat_channels where id = ?").param(v.channelId()).query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).single();
      String name = c[0];
      if (c[1].equals("dm") || (c[1].equals("group") && name.isBlank())) {
        name = String.join(", ", membersOf(v.channelId()).stream().filter(p -> !p.id().equals(me)).map(Person::name).toList());
      }
      out.add(new ThreadSummary(v, v.channelId(), name, c[1]));
    }
    return out;
  }

  public MessageView post(UUID channelId, @Nullable String body, @Nullable UUID parentId, @Nullable Collection<UUID> fileIds, @Nullable Collection<UUID> mentionIds) {
    UUID me = me();
    var a = access(channelId, me);
    if (!canPost(a, me)) throw ApiException.forbidden(a.archived() ? "This channel is archived." : "Only admins can post in an announcement channel.");
    String text = body == null ? "" : body.trim();
    var files = fileIds == null ? List.<UUID>of() : List.copyOf(new LinkedHashSet<>(fileIds));
    if (text.isEmpty() && files.isEmpty()) throw ApiException.badRequest("empty_message", "Write something or attach a file.");
    if (text.length() > 4000) throw ApiException.badRequest("message_too_long", "A message is up to 4000 characters.");
    if (parentId != null) {
      var parent = jdbc.sql("select channel_id, parent_id from chat_messages where id = ? and deleted_at is null")
          .param(parentId).query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).optional()
          .orElseThrow(() -> ApiException.notFound("Message not found."));
      if (!parent[0].equals(channelId)) throw ApiException.badRequest("invalid_thread", "That message is in another channel.");
      if (parent[1] != null) throw ApiException.badRequest("invalid_thread", "Reply to the first message of the thread.");
    }
    if (!a.member()) addMember(channelId, me, "member");
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into chat_messages (id, tenant_id, channel_id, author_id, parent_id, body) values (?, ?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), channelId, me, parentId, text).update();
    for (UUID f : files) {
      int n = jdbc.sql("update chat_files set message_id = ? where id = ? and channel_id = ? and uploaded_by = ? and message_id is null")
          .params(id, f, channelId, me).update();
      if (n != 1) throw ApiException.badRequest("invalid_file", "A file can't be attached.");
    }
    jdbc.sql("update chat_members set last_read_at = now() where channel_id = ? and membership_id = ?").params(channelId, me).update();

    var ev = new HashMap<String, Object>();
    ev.put("channelId", channelId.toString());
    ev.put("messageId", id.toString());
    ev.put("parentId", parentId == null ? "" : parentId.toString());
    outbox.publish("chat.message", ev);
    notifyPeople(channelId, a, me, id, text, mentionIds);
    return views(jdbc.sql(MSG_SELECT + "\n where x.id = ?").param(id).query((r, i) -> msgRow(r)).list(), me, manages(me), adminChannels(me)).get(0);
  }

  private void notifyPeople(UUID channelId, Access a, UUID me, UUID messageId, String text, @Nullable Collection<UUID> mentionIds) {
    var who = new LinkedHashSet<UUID>();
    if (a.kind().equals("dm")) {
      who.addAll(jdbc.sql("select membership_id from chat_members where channel_id = ? and membership_id <> ? and not muted").params(channelId, me)
          .query(UUID.class).list());
    }
    if (mentionIds != null && !mentionIds.isEmpty()) {
      who.addAll(jdbc.sql("select membership_id from chat_members where channel_id = :c and membership_id in (:ids)")
          .param("c", channelId).param("ids", mentionIds).query(UUID.class).list());
    }
    who.remove(me);
    if (who.isEmpty()) return;
    String author = CurrentUser.require().name();
    String snippet = text.length() > 140 ? text.substring(0, 140) + "…" : text;
    notifications.notify(who, NotificationType.CHAT_MENTION, a.kind().equals("dm") ? author + " sent you a message" : author + " mentioned you",
        snippet.isBlank() ? "Sent a file" : snippet, "/communication/" + (a.kind().equals("channel") ? "channels" : "direct") + "?c=" + channelId, me);
  }

  public MessageView edit(UUID messageId, String body) {
    UUID me = me();
    var m = message(messageId);
    access(m.channelId(), me);
    if (!m.authorId().equals(me) || m.deletedAt() != null) throw ApiException.forbidden("You can edit only your own messages.");
    String text = body == null ? "" : body.trim();
    if (text.isEmpty() || text.length() > 4000) throw ApiException.badRequest("invalid_message", "A message is 1 to 4000 characters.");
    jdbc.sql("update chat_messages set body = ?, edited_at = now() where id = ?").params(text, messageId).update();
    publish(m);
    return views(jdbc.sql(MSG_SELECT + "\n where x.id = ?").param(messageId).query((r, i) -> msgRow(r)).list(), me, manages(me), adminChannels(me)).get(0);
  }

  public void delete(UUID messageId) {
    UUID me = me();
    var m = message(messageId);
    var a = access(m.channelId(), me);
    if (!m.authorId().equals(me) && !a.admin() && !manages(me)) throw ApiException.forbidden("You can delete only your own messages.");
    jdbc.sql("update chat_messages set body = '', deleted_at = coalesce(deleted_at, now()) where id = ?").param(messageId).update();
    var keys = jdbc.sql("select storage_key from chat_files where message_id = ? and storage_key is not null").param(messageId).query(String.class).list();
    jdbc.sql("delete from chat_files where message_id = ?").param(messageId).update();
    if (!keys.isEmpty()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          for (String k : keys) {
            try { store.delete(k); } catch (RuntimeException ignored) { /* the row is gone; a stray object is harmless */ }
          }
        }
      });
    }
    jdbc.sql("delete from chat_reactions where message_id = ?").param(messageId).update();
    publish(m);
  }

  public MessageView react(UUID messageId, String emoji, boolean on) {
    UUID me = me();
    var m = message(messageId);
    var a = access(m.channelId(), me);
    if (m.deletedAt() != null) throw ApiException.conflict("deleted", "That message was deleted.");
    if (a.archived()) throw ApiException.conflict("archived", "This channel is archived.");
    String e = emoji == null ? "" : emoji.trim();
    if (e.isEmpty() || e.length() > 16) throw ApiException.badRequest("invalid_emoji", "Pick an emoji.");
    if (on) {
      jdbc.sql("insert into chat_reactions (tenant_id, message_id, membership_id, emoji) values (?, ?, ?, ?) on conflict do nothing")
          .params(TenantContext.require(), messageId, me, e).update();
    } else {
      jdbc.sql("delete from chat_reactions where message_id = ? and membership_id = ? and emoji = ?").params(messageId, me, e).update();
    }
    publish(m);
    return views(jdbc.sql(MSG_SELECT + "\n where x.id = ?").param(messageId).query((r, i) -> msgRow(r)).list(), me, manages(me), adminChannels(me)).get(0);
  }

  private MsgRow message(UUID id) {
    return jdbc.sql(MSG_SELECT + "\n where x.id = ?").param(id).query((rs, i) -> msgRow(rs)).optional()
        .orElseThrow(() -> ApiException.notFound("Message not found."));
  }

  private void publish(MsgRow m) {
    var ev = new HashMap<String, Object>();
    ev.put("channelId", m.channelId().toString());
    ev.put("messageId", m.id().toString());
    ev.put("parentId", m.parentId() == null ? "" : m.parentId().toString());
    outbox.publish("chat.message", ev);
  }

  // ---- search -------------------------------------------------------------------------------

  /** Messages in channels the person can open. The filter is part of the query: nothing else is ever read. */
  @Transactional(readOnly = true)
  public List<Hit> search(String q, int limit) {
    UUID me = me();
    String text = q == null ? "" : q.trim();
    if (text.length() < 2) return List.of();
    return jdbc.sql("""

            select x.id, x.channel_id, c.name, c.kind, u.name,
                   ts_headline('simple', x.body, plainto_tsquery('simple', :q), 'MaxFragments=1, MaxWords=24, MinWords=8'), x.created_at, x.parent_id
            from chat_messages x
            join chat_channels c on c.id = x.channel_id
            join memberships ms on ms.id = x.author_id join users u on u.id = ms.user_id
            where x.deleted_at is null and x.document @@ plainto_tsquery('simple', :q)
              and (exists (select 1 from chat_members m where m.channel_id = c.id and m.membership_id = :me) or not c.is_private)
            order by x.created_at desc limit :n""")
        .param("q", text).param("me", me).param("n", Math.max(1, Math.min(limit, 50)))
        .query((rs, i) -> new Hit(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
            instant(rs, 7), rs.getObject(8, UUID.class)))
        .list();
  }

  /** Whether the signed-in person may read this message (their channel or a public one). Never throws. */
  @Transactional(readOnly = true)
  public boolean canSee(UUID messageId) {
    try {
      UUID me = me();
      var channel = jdbc.sql("select channel_id from chat_messages where id = ? and deleted_at is null").param(messageId).query(UUID.class).optional();
      if (channel.isEmpty()) return false;
      access(channel.get(), me);
      return true;
    } catch (ApiException e) {
      return false;
    }
  }

  // ---- files --------------------------------------------------------------------------------

  /** Checks and the database row are in short transactions; the bytes go to the object store in between, outside any transaction. */
  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public FileView upload(UUID channelId, String name, @Nullable String contentType, byte[] bytes) {
    if (bytes == null || bytes.length == 0) throw ApiException.badRequest("empty_file", "The file is empty.");
    if (bytes.length > MAX_FILE) throw ApiException.badRequest("file_too_large", "Files are up to 10 MB.");
    entitlements.requireStorage(bytes.length);
    String clean = (name == null ? "" : name.replaceAll("[\\\\/\\r\\n\"]", "_").trim());
    if (clean.isEmpty()) clean = "file";
    if (clean.length() > 200) clean = clean.substring(clean.length() - 200);
    String type = contentType == null || contentType.isBlank() ? "application/octet-stream" : contentType.trim();
    if (type.length() > 100 || !type.matches("[\\w.+-]+/[\\w.+-]+")) type = "application/octet-stream";
    final String fileName = clean;
    final String fileType = type;
    UUID me = tx.execute(st -> {
      UUID who = me();
      if (!canPost(access(channelId, who), who)) throw ApiException.forbidden("You can't post here.");
      return who;
    });
    UUID id = UUID.randomUUID();
    UUID tenant = TenantContext.require();
    String key = store.enabled() ? tenant + "/chat/" + id : null;
    if (key != null) store.put(key, bytes, fileType);
    try {
      tx.executeWithoutResult(st -> jdbc.sql("insert into chat_files (id, tenant_id, channel_id, uploaded_by, name, content_type, size, data, storage_key) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .params(id, tenant, channelId, me, fileName, fileType, bytes.length, key == null ? bytes : null, key).update());
    } catch (RuntimeException e) {
      if (key != null) {
        try { store.delete(key); } catch (RuntimeException ignored) { /* nothing more to do */ }
      }
      throw e;
    }
    return new FileView(id, clean, type, bytes.length);
  }

  @Transactional(propagation = Propagation.NOT_SUPPORTED)
  public FileData file(UUID id) {
    var f = tx.execute(st -> {
      UUID who = me();
      var row = jdbc.sql("select channel_id, name, content_type, data, storage_key from chat_files where id = ? and message_id is not null")
          .param(id).query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getBytes(4), rs.getString(5)}).optional()
          .orElseThrow(() -> ApiException.notFound("File not found."));
      access((UUID) row[0], who);
      return row;
    });
    byte[] bytes = f[3] != null ? (byte[]) f[3] : store.get((String) f[4]);
    return new FileData((String) f[1], (String) f[2], bytes);
  }

  /** Deletes messages older than the retention period (their replies, reactions and files go with them), in the current workspace. */
  public int purgeOlderThan(int days) {
    var keys = jdbc.sql("""
            select f.storage_key from chat_files f join chat_messages m on m.id = f.message_id
            where m.created_at < now() - make_interval(days => ?) and f.storage_key is not null""").param(days).query(String.class).list();
    int n = jdbc.sql("delete from chat_messages where created_at < now() - make_interval(days => ?)").param(days).update();
    jdbc.sql("delete from chat_files where message_id is null and created_at < now() - make_interval(days => ?)").param(days).update();
    if (!keys.isEmpty()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          for (String k : keys) {
            try { store.delete(k); } catch (RuntimeException ignored) { /* the row is gone; a stray object is harmless */ }
          }
        }
      });
    }
    return n;
  }
}
