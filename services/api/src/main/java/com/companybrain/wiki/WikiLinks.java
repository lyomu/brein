package com.companybrain.wiki;

import com.companybrain.access.AccessExplainer;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/** Wiki page links, for the permission check (ADR 0041 decision 34). */
@Component
class WikiLinks implements AccessExplainer {
  private static final Pattern PAGE = Pattern.compile("^/knowledge/wiki/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(/.*)?$");
  private final WikiAccess access;

  WikiLinks(WikiAccess access) {
    this.access = access;
  }

  @Override
  public Optional<Explanation> explain(String path, UUID membershipId) {
    var m = PAGE.matcher(path);
    if (!m.matches()) return Optional.empty();
    var e = access.explain(UUID.fromString(m.group(1)), membershipId);
    return Optional.of(new Explanation("page", e.allowed(), e.level(), e.rule()));
  }
}
