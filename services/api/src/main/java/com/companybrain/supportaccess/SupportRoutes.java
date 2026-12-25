package com.companybrain.supportaccess;

import com.companybrain.shared.SupportContext;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.server.PathContainer;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * Everything a support session may ask for (ADR 0041 decision 31). Anything not listed is refused, so a new endpoint stays closed to
 * support until someone adds it here. Only reads, apart from leaving. Each read is one the product's own sharing rules still apply to.
 */
final class SupportRoutes {
  /** Open to every support session, whatever the workspace opened. */
  static final String SESSION = "session";

  private static final Map<String, List<String>> READS = Map.of(
      SESSION, List.of(
          "/api/v1/auth/me",
          "/api/v1/support/session"),
      // Projects, tasks and shared wiki pages. Private projects and pages, drafts, sharing lists, followers and AI are not listed.
      SupportContext.WORK, List.of(
          "/api/v1/work/projects",
          "/api/v1/work/projects/{id}",
          "/api/v1/work/projects/{id}/tasks",
          "/api/v1/work/projects/{id}/views",
          "/api/v1/work/projects/{id}/milestones",
          "/api/v1/work/projects/{id}/statuses",
          "/api/v1/work/tasks/by-key/{key}",
          "/api/v1/work/tasks/{id}",
          "/api/v1/work/tasks/{id}/comments",
          "/api/v1/work/tasks/{id}/dependencies",
          "/api/v1/work/tasks/{id}/events",
          "/api/v1/wiki/pages",
          "/api/v1/wiki/pages/{id}",
          "/api/v1/wiki/pages/{id}/comments"),
      // Settings, roles and integrations. These responses carry whether a secret is set, never the secret.
      SupportContext.SETTINGS, List.of(
          "/api/v1/access/roles",
          "/api/v1/access/sso",
          "/api/v1/governance/policy",
          "/api/v1/integrations",
          "/api/v1/locations"));

  /** The only change a support session can make: ending itself. */
  private static final Set<String> WRITES = Set.of("/api/v1/support/leave");

  private static final Map<String, List<PathPattern>> PATTERNS;

  static {
    var parser = PathPatternParser.defaultInstance;
    var built = new java.util.HashMap<String, List<PathPattern>>();
    READS.forEach((area, paths) -> built.put(area, paths.stream().map(parser::parse).toList()));
    PATTERNS = Map.copyOf(built);
  }

  private SupportRoutes() {}

  static boolean allows(String method, String path, Set<String> areas) {
    if (path == null) return false;
    if ("POST".equals(method)) return WRITES.contains(path);
    if (!"GET".equals(method)) return false;
    var container = PathContainer.parsePath(path);
    return PATTERNS.entrySet().stream()
        .filter(e -> e.getKey().equals(SESSION) || areas.contains(e.getKey()))
        .anyMatch(e -> e.getValue().stream().anyMatch(p -> p.matches(container)));
  }

  /** Every path on the list, for the support page and the tests. */
  static Map<String, List<String>> reads() {
    return READS;
  }
}
