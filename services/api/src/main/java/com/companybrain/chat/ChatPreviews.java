package com.companybrain.chat;

import com.companybrain.events.Outbox;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.shared.SafeFetch;
import com.companybrain.shared.TenantContext;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Previews of the links people post in chat (ADR 0024 update). Each link is fetched once per
 * workspace, after the message is saved and outside any transaction, through {@link SafeFetch}: only
 * public https addresses, a size and time limit, and only the page's title, description, site name
 * and picture link are kept. The picture itself is served through Brain, so a reader's browser never
 * contacts the linked site.
 */
@Service
public class ChatPreviews {
  private static final Logger log = LoggerFactory.getLogger(ChatPreviews.class);
  static final int MAX_LINKS = 3;
  private static final Pattern LINK = Pattern.compile("https?://[^\\s<>()\\[\\]{}\"'`|\\\\^]+", Pattern.CASE_INSENSITIVE);
  private static final Pattern CODE_BLOCK = Pattern.compile("```.*?```", Pattern.DOTALL);
  private static final Pattern CODE_SPAN = Pattern.compile("`[^`\\n]*`");
  private static final Pattern META = Pattern.compile("<meta\\s[^>]*>", Pattern.CASE_INSENSITIVE);
  private static final Pattern ATTR = Pattern.compile("([a-zA-Z:_-]+)\\s*=\\s*(\"([^\"]*)\"|'([^']*)')");
  private static final Pattern TITLE = Pattern.compile("<title[^>]*>(.*?)</title>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
  private static final Pattern ENTITY = Pattern.compile("&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos|nbsp);");

  public record Image(String contentType, byte[] bytes) {}

  record Page(String title, String description, String siteName, @Nullable String image) {}

  private final JdbcClient jdbc;
  private final TransactionTemplate tx;
  private final Outbox outbox;
  private final boolean enabled;
  private final boolean allowPlain;
  private final SafeFetch pages;
  private final SafeFetch images;

  ChatPreviews(JdbcClient jdbc, PlatformTransactionManager txManager, Outbox outbox,
      @Value("${cb.chat.previews.enabled:true}") boolean enabled,
      @Value("${cb.chat.previews.max-page-bytes:524288}") long maxPage,
      @Value("${cb.chat.previews.max-image-bytes:5242880}") long maxImage,
      @Value("${cb.chat.previews.timeout-millis:5000}") int timeout,
      @Value("${cb.chat.previews.allow-private-hosts:false}") boolean allowPrivate,
      @Value("${cb.chat.previews.allow-plain-http:false}") boolean allowPlain) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(txManager);
    this.outbox = outbox;
    this.enabled = enabled;
    this.allowPlain = allowPlain;
    this.pages = new SafeFetch(allowPrivate, allowPlain, maxPage, timeout, "Mozilla/5.0 (compatible; BrainLinkPreview)");
    this.images = new SafeFetch(allowPrivate, allowPlain, maxImage, timeout, "Mozilla/5.0 (compatible; BrainLinkPreview)");
  }

  /** The links in a message, in order, without those inside code. Only the first few get a preview. */
  static List<String> links(String text) {
    String plain = CODE_SPAN.matcher(CODE_BLOCK.matcher(text).replaceAll(" ")).replaceAll(" ");
    var out = new LinkedHashSet<String>();
    Matcher m = LINK.matcher(plain);
    while (m.find() && out.size() < MAX_LINKS) {
      String url = m.group().replaceAll("[.,;:!?*_~]+$", "");
      if (url.length() > 2000 || !url.toLowerCase(Locale.ROOT).startsWith("https://") && !url.toLowerCase(Locale.ROOT).startsWith("http://")) continue;
      try {
        URI u = URI.create(url);
        if (u.getHost() == null) continue;
      } catch (IllegalArgumentException e) {
        continue;
      }
      out.add(url);
    }
    return List.copyOf(out);
  }

  /**
   * Records the message's links, inside the caller's transaction, and returns the previews that still
   * need fetching. A link already fetched in this workspace is reused.
   */
  List<UUID> attach(UUID messageId, String text) {
    jdbc.sql("delete from chat_message_links where message_id = ?").param(messageId).update();
    if (!enabled) return List.of();
    var pending = new ArrayList<UUID>();
    int position = 0;
    UUID tenant = TenantContext.require();
    for (String url : links(text)) {
      var row = jdbc.sql("""
              insert into chat_link_previews (id, tenant_id, url) values (?, ?, ?)
              on conflict (tenant_id, url) do update set url = excluded.url
              returning id, status""")
          .params(UUID.randomUUID(), tenant, url)
          .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).single();
      UUID id = (UUID) row[0];
      jdbc.sql("insert into chat_message_links (tenant_id, message_id, preview_id, position) values (?, ?, ?, ?) on conflict do nothing")
          .params(tenant, messageId, id, position++).update();
      if ("pending".equals(row[1])) pending.add(id);
    }
    return pending;
  }

  /** Fetches the previews in the background, as the given workspace. Each one is fetched at most once. */
  void fetchLater(UUID tenant, Collection<UUID> ids) {
    if (!enabled || ids.isEmpty()) return;
    var copy = List.copyOf(ids);
    Thread.ofVirtual().name("chat-preview").start(() -> {
      for (UUID id : copy) {
        try {
          TenantContext.callAs(tenant, () -> {
            fetch(id);
            return null;
          });
        } catch (RuntimeException e) {
          log.debug("Link preview {} failed: {}", id, e.getMessage());
        }
      }
    });
  }

  /** A link's title, description and site name, for other modules (wiki bookmarks). */
  public record LinkSummary(String title, String description, String siteName) {}

  /**
   * Reads one link's preview now, through the same guard (https only, public addresses, size and time
   * limits). Null when previews are off or the page has none. Call it with no transaction open.
   */
  public @Nullable LinkSummary lookup(String url) {
    if (!enabled || url == null || url.length() > 2000) return null;
    URI uri;
    try {
      uri = URI.create(url.strip());
    } catch (IllegalArgumentException e) {
      return null;
    }
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    if (uri.getHost() == null || !scheme.equals("https") && !(allowPlain && scheme.equals("http"))) return null;
    try {
      var r = pages.get(uri, "text/html,application/xhtml+xml", true);
      String type = r.contentType() == null ? "" : r.contentType().toLowerCase(Locale.ROOT);
      if (r.status() != 200 || !(type.contains("text/html") || type.contains("xhtml"))) return null;
      Page page = parse(new String(r.bytes(), charset(type)), r.uri());
      return page.title().isBlank() ? null : new LinkSummary(page.title(), page.description(), page.siteName());
    } catch (IllegalArgumentException | IOException e) {
      log.debug("Link lookup for {} failed: {}", url, e.getMessage());
      return null;
    }
  }

  /** Fetches one preview now (the background task, and tests). */
  void fetch(UUID id) {
    String url = tx.execute(st -> jdbc.sql("select url from chat_link_previews where id = ? and status = 'pending'").param(id)
        .query(String.class).optional().orElse(null));
    if (url == null) return;
    Page page = null;
    try {
      var r = pages.get(URI.create(url), "text/html,application/xhtml+xml", true);
      String type = r.contentType() == null ? "" : r.contentType().toLowerCase(Locale.ROOT);
      if (r.status() == 200 && (type.contains("text/html") || type.contains("xhtml"))) page = parse(new String(r.bytes(), charset(type)), r.uri());
    } catch (IllegalArgumentException | IOException e) {
      log.debug("Link preview for {} not fetched: {}", url, e.getMessage());
    }
    final Page found = page;
    tx.executeWithoutResult(st -> {
      if (found == null || found.title().isBlank()) {
        jdbc.sql("update chat_link_previews set status = 'none', fetched_at = now() where id = ?").param(id).update();
      } else {
        jdbc.sql("""
                update chat_link_previews set status = 'ok', title = ?, description = ?, site_name = ?, image_url = ?, fetched_at = now()
                where id = ?""")
            .params(found.title(), found.description(), found.siteName(), found.image(), id).update();
      }
      // the messages that show this link redraw with the preview (or without the placeholder)
      var messages = jdbc.sql("""
              select m.id, m.channel_id, m.parent_id from chat_message_links l join chat_messages m on m.id = l.message_id
              where l.preview_id = ? and m.deleted_at is null order by m.created_at desc limit 50""")
          .param(id).query((rs, n) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)}).list();
      for (var m : messages) {
        var ev = new HashMap<String, Object>();
        ev.put("channelId", m[1].toString());
        ev.put("messageId", m[0].toString());
        ev.put("parentId", m[2] == null ? "" : m[2].toString());
        outbox.publish("chat.message", ev);
      }
    });
  }

  private static Charset charset(String contentType) {
    var m = Pattern.compile("charset=\"?([\\w.:-]+)").matcher(contentType);
    if (m.find()) {
      try {
        return Charset.forName(m.group(1));
      } catch (RuntimeException ignored) {
        // fall through
      }
    }
    return StandardCharsets.UTF_8;
  }

  /** The page's Open Graph title, description, site name and picture, or its title tag. */
  Page parse(String html, URI base) {
    var meta = new HashMap<String, String>();
    Matcher m = META.matcher(html);
    while (m.find()) {
      Map<String, String> attrs = new HashMap<>();
      Matcher a = ATTR.matcher(m.group());
      while (a.find()) attrs.put(a.group(1).toLowerCase(Locale.ROOT), a.group(3) != null ? a.group(3) : a.group(4));
      String key = attrs.getOrDefault("property", attrs.get("name"));
      String content = attrs.get("content");
      if (key != null && content != null) meta.putIfAbsent(key.toLowerCase(Locale.ROOT), content);
    }
    String title = meta.getOrDefault("og:title", meta.get("twitter:title"));
    if (title == null) {
      Matcher t = TITLE.matcher(html);
      title = t.find() ? t.group(1) : "";
    }
    String description = meta.getOrDefault("og:description", meta.getOrDefault("twitter:description", meta.getOrDefault("description", "")));
    String site = meta.getOrDefault("og:site_name", base.getHost() == null ? "" : base.getHost().replaceFirst("^www\\.", ""));
    String image = meta.getOrDefault("og:image", meta.get("twitter:image"));
    return new Page(clip(text(title), 300), clip(text(description), 500), clip(text(site), 100), image(image, base));
  }

  private @Nullable String image(@Nullable String raw, URI base) {
    if (raw == null || raw.isBlank()) return null;
    try {
      URI u = base.resolve(decode(raw.trim()));
      String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
      if (!scheme.equals("https") && !(allowPlain && scheme.equals("http"))) return null;
      String s = u.toString();
      return s.length() > 2000 ? null : s;
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private static String text(String s) {
    return decode(s.replaceAll("<[^>]*>", " ")).replaceAll("\\s+", " ").trim();
  }

  private static String clip(String s, int max) {
    return s.length() <= max ? s : s.substring(0, max - 1).trim() + "…";
  }

  private static String decode(String s) {
    Matcher m = ENTITY.matcher(s);
    var out = new StringBuilder();
    while (m.find()) {
      String e = m.group(1);
      String r = switch (e) {
        case "amp" -> "&";
        case "lt" -> "<";
        case "gt" -> ">";
        case "quot" -> "\"";
        case "apos" -> "'";
        case "nbsp" -> " ";
        default -> {
          try {
            int cp = e.startsWith("#x") || e.startsWith("#X") ? Integer.parseInt(e.substring(2), 16) : Integer.parseInt(e.substring(1));
            yield Character.isValidCodePoint(cp) && cp != 0 ? new String(Character.toChars(cp)) : "";
          } catch (NumberFormatException ex) {
            yield "";
          }
        }
      };
      m.appendReplacement(out, Matcher.quoteReplacement(r));
    }
    m.appendTail(out);
    return out.toString();
  }

  /** The preview's picture, fetched through the same guard. The caller has already checked who may see it. */
  Image image(String url) {
    try {
      var r = images.get(URI.create(url), "image/png,image/jpeg,image/gif,image/webp", false);
      if (r.status() != 200) throw unavailable();
      String type = SafeFetch.imageType(r.bytes());
      if (type == null) throw unavailable();
      return new Image(type, r.bytes());
    } catch (IllegalArgumentException | IOException e) {
      throw unavailable();
    }
  }

  private static ApiException unavailable() {
    return new ApiException(HttpStatus.BAD_GATEWAY, "preview_image_unavailable", "The preview picture could not be fetched.");
  }
}
