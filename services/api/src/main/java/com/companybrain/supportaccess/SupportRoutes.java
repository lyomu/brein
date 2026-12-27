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
          "/api/v1/support/session",
          "/api/v1/support/repairs"),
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

  /** Ending itself is the one change every support session can make. */
  private static final Set<String> WRITES = Set.of("/api/v1/support/leave");

  /** What each repair a workspace can allow opens (ADR 0050): the reads it needs and its narrow changes. */
  private static final Map<String, List<String>> REPAIR_READS = Map.of(
      "restore", List.of("/api/v1/support/repairs/trash"),
      "workflow", List.of("/api/v1/support/repairs/people"),
      "sharing", List.of("/api/v1/support/repairs/shared"),
      "integrations", List.of());

  private static final Map<String, List<String>> REPAIR_WRITES = Map.of(
      "restore", List.of("/api/v1/support/repairs/projects/{id}/restore", "/api/v1/support/repairs/wiki-pages/{id}/restore"),
      "workflow", List.of("/api/v1/support/repairs/tasks/{id}/status", "/api/v1/support/repairs/reassign"),
      "sharing", List.of("/api/v1/support/repairs/projects/{id}/workspace-access", "/api/v1/support/repairs/wiki-pages/{id}/workspace-access"),
      "integrations", List.of("/api/v1/support/repairs/integrations/{id}/sync"));

  private static final Map<String, List<PathPattern>> PATTERNS = compile(READS);
  private static final Map<String, List<PathPattern>> REPAIR_READ_PATTERNS = compile(REPAIR_READS);
  private static final Map<String, List<PathPattern>> REPAIR_WRITE_PATTERNS = compile(REPAIR_WRITES);

  private static Map<String, List<PathPattern>> compile(Map<String, List<String>> paths) {
    var parser = PathPatternParser.defaultInstance;
    var built = new java.util.HashMap<String, List<PathPattern>>();
    // An {id} is always a UUID. Matching only that shape keeps a named route beside it, such as /projects/drafts,
    // off the list unless it is listed itself.
    paths.forEach((key, list) -> built.put(key, list.stream().map(p -> parser.parse(p.replace("{id}", "{id:[0-9a-fA-F-]+}"))).toList()));
    return Map.copyOf(built);
  }

  private static boolean matches(Map<String, List<PathPattern>> patterns, Set<String> keys, PathContainer path) {
    return patterns.entrySet().stream().filter(e -> keys.contains(e.getKey()))
        .anyMatch(e -> e.getValue().stream().anyMatch(p -> p.matches(path)));
  }

  private SupportRoutes() {}

  static boolean allows(String method, String path, Set<String> areas) {
    return allows(method, path, areas, Set.of());
  }

  /** Repairs only ever add their own listed paths, and only alongside the area they work in. */
  static boolean allows(String method, String path, Set<String> areas, Set<String> repairs) {
    if (path == null) return false;
    var container = PathContainer.parsePath(path);
    Set<String> usable = repairs.stream().filter(r -> areas.contains(areaOf(r))).collect(java.util.stream.Collectors.toSet());
    if ("POST".equals(method)) return WRITES.contains(path) || matches(REPAIR_WRITE_PATTERNS, usable, container);
    if (!"GET".equals(method)) return false;
    var keys = new java.util.HashSet<>(areas);
    keys.add(SESSION);
    return matches(PATTERNS, keys, container) || matches(REPAIR_READ_PATTERNS, usable, container);
  }

  /** The area a repair works in. */
  static String areaOf(String repair) {
    return "integrations".equals(repair) ? SupportContext.SETTINGS : SupportContext.WORK;
  }

  /** Every path on the list, for the support page and the tests. */
  static Map<String, List<String>> reads() {
    return READS;
  }
}
