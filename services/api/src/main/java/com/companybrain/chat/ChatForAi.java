package com.companybrain.chat;

import com.companybrain.shared.ApiException;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What AI actions need from chat (AA-1): finding a channel, naming who a message reaches, and posting
 * through the same {@link Chat#post} as the screen, as the signed-in person.
 */
@Service
@Transactional
public class ChatForAi {
  public record ChannelHit(UUID id, String kind, String name) {}

  /** Someone a message reaches. */
  public record Reader(UUID id, String name) {}

  private final Chat chat;
  private final JdbcClient jdbc;

  ChatForAi(Chat chat, JdbcClient jdbc) {
    this.chat = chat;
    this.jdbc = jdbc;
  }

  /** Channels and groups the signed-in person can open whose name has these words; the first ten when empty. */
  @Transactional(readOnly = true)
  public List<ChannelHit> findChannels(String words) {
    String w = words == null ? "" : words.strip().toLowerCase(Locale.ROOT).replaceFirst("^#", "");
    return chat.channels().stream().filter(c -> !c.kind().equals("dm") && !c.archived())
        .filter(c -> w.isEmpty() || c.name().toLowerCase(Locale.ROOT).contains(w))
        .limit(10).map(c -> new ChannelHit(c.id(), c.kind(), c.name())).toList();
  }

  /** How a card names the channel, as the signed-in person sees it. Not found if they can't open it. */
  @Transactional(readOnly = true)
  public String label(UUID channelId) {
    var c = chat.channel(channelId);
    return c.kind().equals("channel") ? "#" + c.name() : c.name().isBlank() ? "a group conversation" : c.name();
  }

  public void requireCanPost(UUID channelId) {
    chat.requireCanPost(channelId);
  }

  public void requireCanMessage(UUID personId) {
    chat.requireCanMessage(personId);
  }

  public boolean canOpen(UUID channelId, UUID membershipId) {
    return chat.canOpen(channelId, membershipId);
  }

  /** The channel's members, who see the message; at most {@code limit}. */
  @Transactional(readOnly = true)
  public List<Reader> readers(UUID channelId, int limit) {
    return jdbc.sql("""
            select m.membership_id, u.name from chat_members m join memberships ms on ms.id = m.membership_id join users u on u.id = ms.user_id
            where m.channel_id = ? and ms.status = 'active' order by lower(u.name) limit ?""")
        .params(channelId, limit).query((rs, n) -> new Reader(rs.getObject(1, UUID.class), rs.getString(2))).list();
  }

  @Transactional(readOnly = true)
  public int readerCount(UUID channelId) {
    return jdbc.sql("select count(*) from chat_members m join memberships ms on ms.id = m.membership_id where m.channel_id = ? and ms.status = 'active'")
        .param(channelId).query(Integer.class).single();
  }

  /** A posted message: where to open it. */
  public record Posted(UUID messageId, UUID channelId, String link) {}

  /** Posts as the signed-in person, to a channel or, with {@code personId}, to their direct message. */
  public Posted post(Optional<UUID> channelId, Optional<UUID> personId, String body) {
    UUID channel = channelId.orElseGet(() -> chat.openDm(personId.orElseThrow(() -> ApiException.badRequest("no_channel", "Say where to post."))).id());
    var kind = chat.channel(channel).kind();
    var m = chat.post(channel, body, null, null, null);
    return new Posted(m.id(), channel, "/communication/" + (kind.equals("channel") ? "channels" : "dms") + "?c=" + channel + "&m=" + m.id());
  }
}
