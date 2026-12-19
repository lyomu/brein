package com.companybrain.automation;

import com.companybrain.shared.ApiException;
import java.net.InetAddress;
import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Outgoing webhooks go to public https addresses only (no calls into our own network), unless a test or developer allows otherwise. */
@Component
public class UrlGuard {
  private final boolean allowPrivate;

  UrlGuard(@Value("${cb.automation.allow-private-webhooks:false}") boolean allowPrivate) {
    this.allowPrivate = allowPrivate;
  }

  /** The URL if acceptable; otherwise a 400. Used when a rule is saved and again right before it is called. */
  public URI check(String url) {
    URI uri;
    try {
      uri = URI.create(url == null ? "" : url.strip());
    } catch (IllegalArgumentException e) {
      throw ApiException.badRequest("bad_url", "That isn't a valid web address.");
    }
    if (uri.getHost() == null) throw ApiException.badRequest("bad_url", "That isn't a valid web address.");
    boolean https = "https".equals(uri.getScheme());
    if (!https && !(allowPrivate && "http".equals(uri.getScheme()))) throw ApiException.badRequest("bad_url", "Webhooks must use https.");
    if (!allowPrivate) {
      try {
        for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
          if (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress() || a.isMulticastAddress()) {
            throw ApiException.badRequest("bad_url", "That address isn't public.");
          }
        }
      } catch (java.net.UnknownHostException e) {
        throw ApiException.badRequest("bad_url", "That address can't be found.");
      }
    }
    return uri;
  }
}
