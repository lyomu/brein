package com.companybrain.automation;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The shape of a workflow graph, and how a rule from before graphs becomes one (ADR 0042). */
class GraphTest {
  private static Graph.Step action(String id, String next) {
    return new Graph.Step(id, "action", Map.of("type", "notify"), next, null, null, null, null, null);
  }

  private static Graph.Step check(String id, String yes, String no) {
    return new Graph.Step(id, "condition", Map.of(), null, yes, no, null, null, null);
  }

  @Test
  void aBranchingGraphHasNoProblems() {
    var g = new Graph("c", List.of(check("c", "a", "b"), action("a", null), action("b", null)));
    assertThat(g.shapeProblems()).isEmpty();
  }

  @Test
  void loopsCutOffStepsAndBrokenArrowsAreProblems() {
    assertThat(new Graph("a", List.of(action("a", "b"), action("b", "a"))).shapeProblems()).extracting(Graph.Problem::message).anyMatch(m -> m.contains("loop"));
    assertThat(new Graph("a", List.of(action("a", null), action("b", null))).shapeProblems()).extracting(Graph.Problem::stepId).containsExactly("b");
    assertThat(new Graph("a", List.of(action("a", "x"))).shapeProblems()).extracting(Graph.Problem::message).anyMatch(m -> m.contains("isn't there"));
    assertThat(new Graph("a", List.of(action("a", "a"))).shapeProblems()).extracting(Graph.Problem::message).anyMatch(m -> m.contains("itself"));
    assertThat(new Graph(null, List.of(action("a", null))).shapeProblems()).extracting(Graph.Problem::message).containsExactly("Choose the first step.");
    assertThat(new Graph(null, List.of()).shapeProblems()).hasSize(1);
  }

  @Test
  void aRuleBecomesACheckThenItsActionsInOrderWithFixedIds() {
    var g = Graph.fromRule(List.of(Map.of("field", "priority", "op", "gt", "value", "2")),
        List.of(Map.of("type", "approval", "approverId", "m1"), Map.of("type", "create_task", "projectId", "p1")));
    assertThat(g.start()).isEqualTo("c");
    assertThat(g.steps()).extracting(Graph.Step::id).containsExactly("c", "a0", "a1");
    assertThat(g.step("c").yes()).isEqualTo("a0");
    assertThat(g.step("c").no()).isNull();
    assertThat(g.step("a0").type()).isEqualTo("approval");
    assertThat(g.step("a0").next()).isEqualTo("a1");
    assertThat(g.step("a1").config()).containsEntry("type", "create_task");
    assertThat(g.shapeProblems()).isEmpty();
    assertThat(Graph.fromRule(List.of(), List.of(Map.of("type", "notify"))).start()).isEqualTo("a0");
  }

  @Test
  void conditionsCanNeedAllOrAny() {
    var conds = List.<Map<String, Object>>of(Map.of("field", "a", "op", "eq", "value", "1"), Map.of("field", "b", "op", "eq", "value", "2"));
    assertThat(Automation.matches(conds, Map.of("a", "1", "b", "9"), false)).isFalse();
    assertThat(Automation.matches(conds, Map.of("a", "1", "b", "9"), true)).isTrue();
    assertThat(Automation.matches(conds, Map.of("a", "0", "b", "9"), true)).isFalse();
    assertThat(Automation.matches(List.of(), Map.of(), true)).isTrue();
  }
}
