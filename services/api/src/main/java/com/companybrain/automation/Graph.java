package com.companybrain.automation;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A workflow as steps joined by arrows (ADR 0042). A condition goes on by {@code yes} or {@code no}; an
 * approval by {@code next} when approved or {@code rejected}; an action and a wait by {@code next}. An
 * arrow that leads nowhere ends the run. Graphs have no loops, so every run ends.
 */
public record Graph(@Nullable String start, List<Step> steps) {
  static final int MAX_STEPS = 50;
  static final List<String> TYPES = List.of("condition", "action", "approval", "wait");

  public record Step(String id, @Schema(allowableValues = {"condition", "action", "approval", "wait"}) String type, Map<String, Object> config,
      @Nullable String next, @Nullable String yes, @Nullable String no, @Nullable String rejected, @Nullable Double x, @Nullable Double y) {

    /** The arrows this kind of step may have, by name, with where each one goes (null when it goes nowhere). */
    Map<String, String> exits() {
      var out = new LinkedHashMap<String, String>();
      switch (type) {
        case "condition" -> {
          out.put("yes", yes);
          out.put("no", no);
        }
        case "approval" -> {
          out.put("next", next);
          out.put("rejected", rejected);
        }
        default -> out.put("next", next);
      }
      return out;
    }
  }

  public record Problem(@Nullable String stepId, String message) {}

  public Graph {
    steps = steps == null ? List.of() : List.copyOf(steps);
  }

  @Nullable Step step(@Nullable String id) {
    if (id == null) return null;
    for (var s : steps) if (s.id().equals(id)) return s;
    return null;
  }

  /** What is wrong with the shape: missing or duplicate steps, arrows to nowhere, steps cut off from the start, loops. */
  List<Problem> shapeProblems() {
    var problems = new ArrayList<Problem>();
    if (steps.isEmpty()) {
      problems.add(new Problem(null, "Add at least one step."));
      return problems;
    }
    if (steps.size() > MAX_STEPS) problems.add(new Problem(null, "A workflow can have at most " + MAX_STEPS + " steps."));
    var ids = new HashSet<String>();
    for (var s : steps) {
      if (s.id() == null || s.id().isBlank()) problems.add(new Problem(null, "Every step needs an id."));
      else if (!ids.add(s.id())) problems.add(new Problem(s.id(), "Two steps share the id " + s.id() + "."));
      if (!TYPES.contains(s.type())) problems.add(new Problem(s.id(), "Unknown kind of step."));
    }
    if (start == null || step(start) == null) {
      problems.add(new Problem(null, "Choose the first step."));
      return problems;
    }
    for (var s : steps) {
      for (var e : s.exits().entrySet()) {
        if (e.getValue() == null) continue;
        if (e.getValue().equals(s.id())) problems.add(new Problem(s.id(), "A step can't lead to itself."));
        else if (step(e.getValue()) == null) problems.add(new Problem(s.id(), "An arrow leads to a step that isn't there."));
      }
    }
    var reached = new HashSet<String>();
    var stack = new ArrayList<String>(List.of(start));
    while (!stack.isEmpty()) {
      var s = step(stack.removeLast());
      if (s == null || !reached.add(s.id())) continue;
      for (var to : s.exits().values()) if (to != null) stack.add(to);
    }
    for (var s : steps) if (s.id() != null && !reached.contains(s.id())) problems.add(new Problem(s.id(), "Not connected to the first step, so it never runs."));
    String loop = loopAt();
    if (loop != null) problems.add(new Problem(loop, "These steps go round in a loop. Every path must reach an end."));
    return problems;
  }

  /** A step on a loop, or null when there is none. */
  private @Nullable String loopAt() {
    var state = new HashMap<String, Integer>(); // 1 visiting, 2 done
    for (var s : steps) {
      String hit = visit(s.id(), state);
      if (hit != null) return hit;
    }
    return null;
  }

  private @Nullable String visit(@Nullable String id, Map<String, Integer> state) {
    var s = step(id);
    if (s == null) return null;
    Integer seen = state.get(id);
    if (seen != null) return seen == 1 ? id : null;
    state.put(id, 1);
    for (var to : s.exits().values()) {
      if (to == null || to.equals(id)) continue;
      String hit = visit(to, state);
      if (hit != null) return hit;
    }
    state.put(id, 2);
    return null;
  }

  /**
   * A rule from before graphs: its conditions as one check, then its actions in order. Step ids are
   * fixed ("c", "a0", "a1" ...), so a run paused at an approval can find its place again.
   */
  static Graph fromRule(List<Map<String, Object>> conditions, List<Map<String, Object>> actions) {
    var steps = new ArrayList<Step>();
    for (int i = 0; i < actions.size(); i++) {
      var a = actions.get(i);
      String next = i + 1 < actions.size() ? "a" + (i + 1) : null;
      double y = 120.0 * (i + (conditions.isEmpty() ? 0 : 1));
      if ("approval".equals(a.get("type"))) {
        var config = new HashMap<String, Object>(a);
        config.remove("type");
        steps.add(new Step("a" + i, "approval", config, next, null, null, null, 0.0, y));
      } else {
        steps.add(new Step("a" + i, "action", new HashMap<>(a), next, null, null, null, 0.0, y));
      }
    }
    if (!conditions.isEmpty()) {
      steps.addFirst(new Step("c", "condition", Map.of("conditions", conditions, "match", "all"), null, actions.isEmpty() ? null : "a0", null, null, 0.0, 0.0));
      return new Graph("c", steps);
    }
    return new Graph(steps.isEmpty() ? null : "a0", steps);
  }

  /** The ids of every step, for checks that must look at each one. */
  Set<String> ids() {
    var out = new HashSet<String>();
    for (var s : steps) out.add(s.id());
    return out;
  }
}
