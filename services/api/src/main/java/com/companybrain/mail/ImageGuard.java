package com.companybrain.mail;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.List;

/**
 * The rules for which addresses the picture proxy may fetch from (ADR 0037). The danger is that a
 * sender could make our server fetch something inside our own network (a database, a cloud
 * metadata address) by hiding such an address in a picture link. So only plain public web
 * addresses pass: https, no user name in the link, the usual ports, and every address the host
 * name resolves to must be a public one. Two switches exist for tests only.
 */
final class ImageGuard {
  private final boolean allowPrivate;
  private final boolean allowPlain;

  ImageGuard(boolean allowPrivate, boolean allowPlain) {
    this.allowPrivate = allowPrivate;
    this.allowPlain = allowPlain;
  }

  /** Checks the link and returns the addresses it may be fetched from (all vetted). Throws IllegalArgumentException with a plain reason. */
  List<InetAddress> vet(URI uri) {
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
    if (!scheme.equals("https") && !(allowPlain && scheme.equals("http"))) throw new IllegalArgumentException("Only secure (https) picture links are fetched.");
    if (uri.getHost() == null || uri.getHost().isBlank()) throw new IllegalArgumentException("The picture link has no host.");
    if (uri.getRawUserInfo() != null) throw new IllegalArgumentException("Picture links with a user name are not fetched.");
    int port = port(uri);
    if (!allowPrivate && port != 443 && port != 80) throw new IllegalArgumentException("That port is not allowed for pictures.");
    InetAddress[] all;
    try {
      all = InetAddress.getAllByName(uri.getHost());
    } catch (UnknownHostException e) {
      throw new IllegalArgumentException("The picture host could not be found.");
    }
    if (all.length == 0) throw new IllegalArgumentException("The picture host could not be found.");
    for (var a : all) {
      if (!allowPrivate && blocked(a)) throw new IllegalArgumentException("That picture is on a private address and is not fetched.");
    }
    return List.of(all);
  }

  static int port(URI uri) {
    return uri.getPort() != -1 ? uri.getPort() : "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
  }

  /** True for loopback, private, link-local, shared (carrier-grade), multicast, unspecified and unique-local addresses. */
  static boolean blocked(InetAddress a) {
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
}
