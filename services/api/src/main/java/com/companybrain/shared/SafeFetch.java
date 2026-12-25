package com.companybrain.shared;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Fetches a web address on someone's behalf without becoming a way into our own network: the mail
 * picture proxy (ADR 0037) and chat link previews (ADR 0024) use it. The danger is a link that makes
 * our server fetch something inside the network (a database, a cloud metadata address). So only
 * plain public web addresses pass: https, no user name in the link, the usual ports, and every
 * address the host name resolves to must be public. It connects to the very address it vetted (a
 * host name cannot change its answer between the check and the connection), follows at most three
 * redirects and vets each, refuses compressed answers and stops at a size limit. Two switches exist
 * for tests only.
 */
public final class SafeFetch {
  public static final int MAX_REDIRECTS = 3;
  static final int MAX_HEADER = 16 * 1024;

  private final boolean allowPrivate;
  private final boolean allowPlain;
  private final long maxBytes;
  private final int timeoutMillis;
  private final String agent;

  public SafeFetch(boolean allowPrivate, boolean allowPlain, long maxBytes, int timeoutMillis, String agent) {
    this.allowPrivate = allowPrivate;
    this.allowPlain = allowPlain;
    this.maxBytes = maxBytes;
    this.timeoutMillis = timeoutMillis;
    this.agent = agent;
  }

  /** The final answer. {@code truncated} when only the first {@code maxBytes} were kept. */
  public record Result(int status, String contentType, byte[] bytes, boolean truncated, URI uri) {}

  /**
   * Fetches the address, following redirects. With {@code keepStart}, a body over the size limit is
   * cut there instead of refused (enough for the head of a web page). Throws
   * IllegalArgumentException with a plain reason for a refused link, IOException for a failed fetch.
   */
  public Result get(URI start, String accept, boolean keepStart) throws IOException {
    URI uri = start;
    for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
      List<InetAddress> addresses = vet(uri);
      var r = once(uri, addresses.get(0), accept, keepStart);
      if (r.redirect != null) {
        uri = uri.resolve(r.redirect);
        continue;
      }
      return new Result(r.status, r.contentType, r.bytes, r.truncated, uri);
    }
    throw new IOException("The link redirects too many times.");
  }

  /** Checks the link and returns the addresses it may be fetched from (all vetted). Throws IllegalArgumentException with a plain reason. */
  public List<InetAddress> vet(URI uri) {
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    if (!scheme.equals("https") && !(allowPlain && scheme.equals("http"))) throw new IllegalArgumentException("Only secure (https) links are fetched.");
    if (uri.getHost() == null || uri.getHost().isBlank()) throw new IllegalArgumentException("The link has no host.");
    if (uri.getRawUserInfo() != null) throw new IllegalArgumentException("Links with a user name are not fetched.");
    int port = port(uri);
    if (!allowPrivate && port != 443 && port != 80) throw new IllegalArgumentException("That port is not allowed.");
    InetAddress[] all;
    try {
      all = InetAddress.getAllByName(uri.getHost());
    } catch (UnknownHostException e) {
      throw new IllegalArgumentException("The host could not be found.");
    }
    if (all.length == 0) throw new IllegalArgumentException("The host could not be found.");
    for (var a : all) {
      if (!allowPrivate && blocked(a)) throw new IllegalArgumentException("That link is on a private address and is not fetched.");
    }
    return List.of(all);
  }

  /**
   * The picture type judged by the first bytes, never by what the server claims: png, jpeg, gif or
   * webp. Null for anything else, vector pictures included (they can carry scripts).
   */
  public static @Nullable String imageType(byte[] b) {
    if (b.length > 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
    if (b.length > 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff) return "image/jpeg";
    if (b.length > 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') return "image/gif";
    if (b.length > 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "image/webp";
    return null;
  }

  public static int port(URI uri) {
    return uri.getPort() != -1 ? uri.getPort() : "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
  }

  /** True for loopback, private, link-local, shared (carrier-grade), multicast, unspecified and unique-local addresses. */
  public static boolean blocked(InetAddress a) {
    if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) return true;
    byte[] b = a.getAddress();
    if (b.length == 4) {
      int first = b[0] & 0xff, second = b[1] & 0xff;
      if (first == 0) return true; // 0.0.0.0/8
      if (first == 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 shared address space
      if (first == 192 && second == 0 && (b[2] & 0xff) == 0) return true; // 192.0.0.0/24
      if (first == 198 && (second == 18 || second == 19)) return true; // benchmarking
      if (first >= 240) return true; // reserved and broadcast
      return false;
    }
    if (b.length == 16) {
      if ((b[0] & 0xfe) == 0xfc) return true; // fc00::/7 unique local
      boolean mapped = true; // ::ffff:a.b.c.d written as IPv6
      for (int i = 0; i < 10; i++) if (b[i] != 0) mapped = false;
      if (mapped && (b[10] & 0xff) == 0xff && (b[11] & 0xff) == 0xff) {
        try {
          return blocked(InetAddress.getByAddress(new byte[] {b[12], b[13], b[14], b[15]}));
        } catch (UnknownHostException e) {
          return true;
        }
      }
      if (b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0d && b[3] == (byte) 0xb8) return true; // documentation range
    }
    return false;
  }

  private record Response(int status, String redirect, String contentType, byte[] bytes, boolean truncated) {}

  /** One plain HTTP/1.1 request to an address we already vetted. */
  private Response once(URI uri, InetAddress address, String accept, boolean keepStart) throws IOException {
    int port = port(uri);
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
      String req = "GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\nUser-Agent: " + agent + "\r\n"
          + "Accept: " + accept + "\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n";
      s.getOutputStream().write(req.getBytes(StandardCharsets.US_ASCII));
      s.getOutputStream().flush();
      return read(s.getInputStream(), keepStart);
    }
  }

  private static boolean isIpLiteral(String host) {
    return host.indexOf(':') >= 0 || host.matches("[0-9.]+");
  }

  private Response read(InputStream in, boolean keepStart) throws IOException {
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
    String type = "";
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
          if (!value.equalsIgnoreCase("identity")) throw new IOException("Compressed answers are not accepted.");
        }
        case "content-type" -> type = value;
        case "location" -> location = value;
        default -> { }
      }
    }
    if (code >= 300 && code < 400 && location != null) return new Response(code, location, type, new byte[0], false);
    if (code != 200) return new Response(code, null, type, new byte[0], false);
    if (length > maxBytes && !keepStart) throw new IOException("Too large.");
    var out = new ByteArrayOutputStream();
    boolean cut = false;
    try {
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
          copy(in, out, n);
          line(in); // the line break after the chunk
        }
      } else if (length >= 0) {
        copy(in, out, length);
      } else {
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) {
          out.write(buf, 0, n);
          if (out.size() > maxBytes) throw new TooLarge();
        }
      }
    } catch (TooLarge e) {
      if (!keepStart) throw new IOException("Too large.");
      cut = true;
    }
    byte[] bytes = out.toByteArray();
    if (bytes.length > maxBytes) bytes = java.util.Arrays.copyOf(bytes, (int) maxBytes);
    return new Response(200, null, type, bytes, cut);
  }

  private static final class TooLarge extends IOException {
    TooLarge() {
      super("Too large.");
    }
  }

  private void copy(InputStream in, ByteArrayOutputStream out, long n) throws IOException {
    byte[] buf = new byte[8192];
    long left = n;
    while (left > 0) {
      int got = in.read(buf, 0, (int) Math.min(buf.length, left));
      if (got < 0) throw new IOException("Cut short.");
      out.write(buf, 0, got);
      left -= got;
      if (out.size() > maxBytes) throw new TooLarge();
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
