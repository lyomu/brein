package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CbProperties;
import com.companybrain.shared.Nullable;
import jakarta.servlet.http.HttpServletRequest;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;

/**
 * A workspace's IP allow list: addresses (203.0.113.7) and ranges in CIDR form (203.0.113.0/24,
 * 2001:db8::/32). Parsed as literals only, so nothing here ever looks a name up.
 */
final class IpRules {
  private IpRules() {}

  record Range(byte[] network, int bits, String text) {
    boolean contains(byte[] address) {
      if (address.length != network.length) return false;
      int full = bits / 8, rest = bits % 8;
      for (int i = 0; i < full; i++) if (address[i] != network[i]) return false;
      if (rest == 0) return true;
      int mask = (0xFF << (8 - rest)) & 0xFF;
      return (address[full] & mask) == (network[full] & mask);
    }
  }

  /** Checks and normalises each entry; a bad one is refused with its text in the message. */
  static List<Range> parse(List<String> entries) {
    var out = new ArrayList<Range>();
    for (String raw : entries) {
      String s = raw == null ? "" : raw.strip();
      if (s.isEmpty()) continue;
      out.add(parseOne(s));
    }
    return out;
  }

  static Range parseOne(String s) {
    int slash = s.indexOf('/');
    String host = slash < 0 ? s : s.substring(0, slash);
    byte[] bytes = literal(host);
    if (bytes == null) throw ApiException.badRequest("invalid_ip", "\"" + s + "\" isn't an IP address or range.");
    int max = bytes.length * 8;
    int bits = max;
    if (slash >= 0) {
      try {
        bits = Integer.parseInt(s.substring(slash + 1));
      } catch (NumberFormatException e) {
        bits = -1;
      }
      if (bits < 8 || bits > max) throw ApiException.badRequest("invalid_ip", "\"" + s + "\" has a range size that doesn't fit (/8 to /" + max + ").");
    }
    byte[] network = bytes.clone();
    for (int i = 0; i < network.length; i++) {
      int keep = Math.max(0, Math.min(8, bits - i * 8));
      network[i] = (byte) (network[i] & ((0xFF << (8 - keep)) & 0xFF));
    }
    String text = bits == max ? addressText(network) : addressText(network) + "/" + bits;
    return new Range(network, bits, text);
  }

  static boolean allowed(List<Range> ranges, @Nullable String ip) {
    if (ranges.isEmpty()) return true;
    byte[] address = ip == null ? null : literal(ip);
    if (address == null) return false;
    // An IPv4 address that arrives as ::ffff:a.b.c.d is checked as the IPv4 address it is.
    if (address.length == 16 && isMappedV4(address)) {
      byte[] v4 = java.util.Arrays.copyOfRange(address, 12, 16);
      for (var r : ranges) if (r.contains(v4)) return true;
    }
    for (var r : ranges) if (r.contains(address)) return true;
    return false;
  }

  /** The caller's address as the nearest proxy reports it (the last X-Forwarded-For entry, when trusted), as the console records it. */
  static String clientIp(HttpServletRequest request, CbProperties props) {
    String forwarded = props.trustForwardedHost() ? request.getHeader("X-Forwarded-For") : null;
    String ip = forwarded == null || forwarded.isBlank() ? request.getRemoteAddr() : forwarded.substring(forwarded.lastIndexOf(',') + 1).strip();
    return ip == null ? "" : ip.length() > 64 ? ip.substring(0, 64) : ip;
  }

  @Nullable
  private static byte[] literal(String host) {
    String h = host.strip();
    if (h.startsWith("[") && h.endsWith("]")) h = h.substring(1, h.length() - 1);
    if (h.isEmpty() || !h.matches("[0-9A-Fa-f:.]+")) return null;
    try {
      return InetAddress.ofLiteral(h).getAddress();
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private static boolean isMappedV4(byte[] a) {
    for (int i = 0; i < 10; i++) if (a[i] != 0) return false;
    return a[10] == (byte) 0xFF && a[11] == (byte) 0xFF;
  }

  private static String addressText(byte[] network) {
    try {
      return InetAddress.getByAddress(network).getHostAddress();
    } catch (java.net.UnknownHostException e) {
      throw new IllegalStateException(e);
    }
  }
}
