package com.companybrain.mail;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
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
 * that appear in the message itself, only from public https addresses (see {@link ImageGuard}), it
 * connects to the very address it vetted (so a host name cannot change its answer between the check
 * and the connection), follows at most three redirects and vets each, and only passes on real
 * png, jpeg, gif and webp files up to a size limit. Vector pictures are refused because they can
 * carry scripts.
 */
@Service
public class MailImageProxy {
  static final int MAX_REDIRECTS = 3;
  static final int MAX_HEADER = 16 * 1024;

  private final JdbcClient jdbc;
  private final Mailboxes mailboxes;
  private final ImageGuard guard;
  private final long maxBytes;
  private final int timeoutMillis;
  private final TransactionTemplate tx;

  MailImageProxy(JdbcClient jdbc, Mailboxes mailboxes, PlatformTransactionManager txManager,
      @Value("${cb.mail.image-proxy.allow-private-hosts:false}") boolean allowPrivate,
      @Value("${cb.mail.image-proxy.allow-plain-http:false}") boolean allowPlain,
      @Value("${cb.mail.image-proxy.max-bytes:5242880}") long maxBytes,
      @Value("${cb.mail.image-proxy.timeout-millis:8000}") int timeoutMillis) {
    this.jdbc = jdbc;
    this.mailboxes = mailboxes;
    this.tx = new TransactionTemplate(txManager);
    this.guard = new ImageGuard(allowPrivate, allowPlain);
    this.maxBytes = maxBytes;
    this.timeoutMillis = timeoutMillis;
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
      for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
        List<InetAddress> addresses = guard.vet(uri);
        var r = get(uri, addresses.get(0));
        if (r.redirect != null) {
          uri = uri.resolve(r.redirect);
          continue;
        }
        if (r.status != 200) throw bad("The picture server answered " + r.status + ".");
        return picture(r.bytes);
      }
      throw bad("The picture link redirects too many times.");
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
    String type = null;
    if (b.length > 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') type = "image/png";
    else if (b.length > 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff) type = "image/jpeg";
    else if (b.length > 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') type = "image/gif";
    else if (b.length > 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') type = "image/webp";
    if (type == null) throw bad("That isn't a picture this viewer can show.");
    return new Picture(type, b);
  }

  private record Response(int status, String redirect, byte[] bytes) {}

  /** One plain HTTP/1.1 request to an address we already vetted. */
  private Response get(URI uri, InetAddress address) throws IOException {
    int port = ImageGuard.port(uri);
    boolean tls = "https".equalsIgnoreCase(uri.getScheme());
    try (Socket raw = new Socket()) {
      raw.connect(new InetSocketAddress(address, port), timeoutMillis);
      raw.setSoTimeout(timeoutMillis);
      Socket s = raw;
      if (tls) {
        SSLSocket ssl = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(raw, uri.getHost(), port, true);
        SSLParameters p = ssl.getSSLParameters();
        p.setEndpointIdentificationAlgorithm("HTTPS");
        if (!isIpLiteral(uri.getHost())) p.setServerNames(List.of(new SNIHostName(uri.getHost())));
        ssl.setSSLParameters(p);
        ssl.startHandshake();
        s = ssl;
      }
      String path = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
      if (uri.getRawQuery() != null) path += "?" + uri.getRawQuery();
      String host = uri.getHost() + ((port == 443 && tls) || (port == 80 && !tls) ? "" : ":" + port);
      String req = "GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\nUser-Agent: Mozilla/5.0 (compatible; BrainImageProxy)\r\n"
          + "Accept: image/png,image/jpeg,image/gif,image/webp\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n";
      s.getOutputStream().write(req.getBytes(StandardCharsets.US_ASCII));
      s.getOutputStream().flush();
      return read(s.getInputStream());
    }
  }

  private static boolean isIpLiteral(String host) {
    return host.indexOf(':') >= 0 || host.matches("[0-9.]+");
  }

  private Response read(InputStream in) throws IOException {
    String status = line(in);
    String[] parts = status.split(" ", 3);
    if (parts.length < 2 || !parts[0].startsWith("HTTP/")) throw new IOException("Not an HTTP answer.");
    int code;
    try {
      code = Integer.parseInt(parts[1]);
    } catch (NumberFormatException e) {
      throw new IOException("Not an HTTP answer.");
    }
    long length = -1;
    boolean chunked = false;
    String location = null;
    int headerBytes = status.length();
    for (String h; !(h = line(in)).isEmpty(); ) {
      headerBytes += h.length();
      if (headerBytes > MAX_HEADER) throw new IOException("Headers too large.");
      int colon = h.indexOf(':');
      if (colon < 0) continue;
      String name = h.substring(0, colon).strip().toLowerCase(Locale.ROOT), value = h.substring(colon + 1).strip();
      switch (name) {
        case "content-length" -> {
          try {
            length = Long.parseLong(value);
          } catch (NumberFormatException e) {
            throw new IOException("Bad length.");
          }
        }
        case "transfer-encoding" -> chunked = value.toLowerCase(Locale.ROOT).contains("chunked");
        case "content-encoding" -> {
          if (!value.equalsIgnoreCase("identity")) throw new IOException("Compressed pictures are not accepted.");
        }
        case "location" -> location = value;
        default -> { }
      }
    }
    if (code >= 300 && code < 400 && location != null) return new Response(code, location, new byte[0]);
    if (code != 200) return new Response(code, null, new byte[0]);
    if (length > maxBytes) throw new IOException("Too large.");
    var out = new ByteArrayOutputStream();
    if (chunked) {
      while (true) {
        String size = line(in);
        int semi = size.indexOf(';');
        long n;
        try {
          n = Long.parseLong((semi >= 0 ? size.substring(0, semi) : size).strip(), 16);
        } catch (NumberFormatException e) {
          throw new IOException("Bad chunk.");
        }
        if (n == 0) break;
        if (out.size() + n > maxBytes) throw new IOException("Too large.");
        copy(in, out, n);
        line(in); // the line break after the chunk
      }
    } else if (length >= 0) {
      copy(in, out, length);
    } else {
      byte[] buf = new byte[8192];
      for (int n; (n = in.read(buf)) > 0; ) {
        out.write(buf, 0, n);
        if (out.size() > maxBytes) throw new IOException("Too large.");
      }
    }
    return new Response(200, null, out.toByteArray());
  }

  private static void copy(InputStream in, ByteArrayOutputStream out, long n) throws IOException {
    byte[] buf = new byte[8192];
    long left = n;
    while (left > 0) {
      int got = in.read(buf, 0, (int) Math.min(buf.length, left));
      if (got < 0) throw new IOException("Cut short.");
      out.write(buf, 0, got);
      left -= got;
    }
  }

  private static String line(InputStream in) throws IOException {
    var sb = new StringBuilder();
    for (int c; (c = in.read()) >= 0; ) {
      if (c == '\n') break;
      if (c != '\r') sb.append((char) c);
      if (sb.length() > MAX_HEADER) throw new IOException("Line too long.");
    }
    return sb.toString();
  }
}
