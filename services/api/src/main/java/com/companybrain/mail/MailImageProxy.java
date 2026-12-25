package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.SafeFetch;
import java.io.IOException;
import java.net.URI;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Fetches a picture that a received message links to, on behalf of a reader who chose to show
 * pictures (ADR 0037). Going through the server means the sender sees our server's address, not the
 * reader's, and gets no cookies or browser details. It still tells the sender the message was
 * opened, which is why it runs only when the reader asks.
 *
 * <p>It is built so it cannot be turned into a way to reach our own network: it only fetches links
 * that appear in the message itself, only from public https addresses (see {@link SafeFetch}), it
 * connects to the very address it vetted (so a host name cannot change its answer between the check
 * and the connection), follows at most three redirects and vets each, and only passes on real
 * png, jpeg, gif and webp files up to a size limit. Vector pictures are refused because they can
 * carry scripts.
 */
@Service
public class MailImageProxy {
  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final SafeFetch fetcher;
  private final TransactionTemplate tx;

  MailImageProxy(JdbcClient jdbc, Mailboxes mailboxes, PlatformTransactionManager txManager,
      @Value("${cb.mail.image-proxy.allow-private-hosts:false}") boolean allowPrivate,
      @Value("${cb.mail.image-proxy.allow-plain-http:false}") boolean allowPlain,
      @Value("${cb.mail.image-proxy.max-bytes:5242880}") long maxBytes,
      @Value("${cb.mail.image-proxy.timeout-millis:8000}") int timeoutMillis) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.tx = new TransactionTemplate(txManager);
    this.fetcher = new SafeFetch(allowPrivate, allowPlain, maxBytes, timeoutMillis, "Mozilla/5.0 (compatible; BrainImageProxy)");
  }

  public record Picture(String contentType, byte[] bytes) {}

  /** Checked in one short transaction; the network fetch happens afterwards, outside it. */
  private void authorise(UUID messageId, String url) {
    UUID me = CurrentUser.require().membershipId();
    var row = jdbc.sql("select mailbox_id, body_html from mail_messages where id = :id").param("id", messageId)
        .query((rs, n) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
        .orElseThrow(() -> ApiException.notFound("That message doesn't exist."));
    if (!mailboxes.canOpen((UUID) row[0], me)) throw ApiException.notFound("That message doesn't exist.");
    String html = (String) row[1];
    // only links the sender put in this message; otherwise this would be an open proxy
    if (html == null || !(html.contains(url) || html.contains(url.replace("&", "&amp;")))) {
      throw ApiException.notFound("That picture isn't part of this message.");
    }
  }

  public Picture fetch(UUID messageId, String url) {
    if (url == null || url.length() > 2000) throw ApiException.badRequest("bad_url", "That picture link isn't valid.");
    tx.executeWithoutResult(st -> authorise(messageId, url));
    URI uri;
    try {
      uri = new URI(url.strip());
    } catch (java.net.URISyntaxException e) {
      throw ApiException.badRequest("bad_url", "That picture link isn't valid.");
    }
    try {
      var r = fetcher.get(uri, "image/png,image/jpeg,image/gif,image/webp", false);
      if (r.status() != 200) throw bad("The picture server answered " + r.status() + ".");
      return picture(r.bytes());
    } catch (IllegalArgumentException e) {
      throw bad(e.getMessage());
    } catch (IOException e) {
      throw bad("The picture could not be fetched.");
    }
  }

  private static ApiException bad(String message) {
    return new ApiException(HttpStatus.BAD_GATEWAY, "image_unavailable", message);
  }

  /** Only real raster pictures, judged by their first bytes and not by what the server claims. */
  static Picture picture(byte[] b) {
    String type = SafeFetch.imageType(b);
    if (type == null) throw bad("That isn't a picture this viewer can show.");
    return new Picture(type, b);
  }
}
