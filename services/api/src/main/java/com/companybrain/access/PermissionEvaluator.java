package com.companybrain.access;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The pure rules, separate from storage so they are easy to test.
 *
 * <ul>
 *   <li>A role applies at its scope and everything below it, so the effective permissions at a
 *       scope are those of every assignment on that scope or one of its ancestors.
 *   <li>An agent acts on someone's behalf: it may only do what both it and that person may do.
 *   <li>Item sharing: the strongest relation a subject holds wins; relations are ordered
 *       viewer &lt; commenter &lt; editor &lt; owner.
 * </ul>
 */
public final class PermissionEvaluator {

  /** A role assignment, flattened: the scope it was given at and that role's permissions. */
  public record Assignment(Scope scope, Set<String> permissions) {}

  public static final List<String> RELATIONS = List.of("viewer", "commenter", "editor", "owner");

  private PermissionEvaluator() {}

  /** @param lineage the scope being checked followed by all its ancestors, up to and including TENANT. */
  public static Set<String> effective(Collection<Assignment> assignments, List<Scope> lineage) {
    Set<String> result = new HashSet<>();
    for (Assignment a : assignments) {
      if (lineage.contains(a.scope())) result.addAll(a.permissions());
    }
    return result;
  }

  public static boolean allows(Collection<Assignment> assignments, List<Scope> lineage, String permission) {
    return effective(assignments, lineage).contains(permission);
  }

  /** Agent on behalf of a person: the intersection, never the union. */
  public static boolean agentAllows(boolean agentMay, boolean invokerMay) {
    return agentMay && invokerMay;
  }

  public static int rank(String relation) {
    int i = RELATIONS.indexOf(relation);
    if (i < 0) throw new IllegalArgumentException("Unknown relation: " + relation);
    return i;
  }

  /** Whether any of the held relations is at least as strong as the one needed. */
  public static boolean satisfies(Collection<String> held, String needed) {
    int need = rank(needed);
    return held.stream().anyMatch(r -> rank(r) >= need);
  }
}
