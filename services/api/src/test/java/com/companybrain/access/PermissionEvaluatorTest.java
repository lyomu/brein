package com.companybrain.access;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.access.PermissionEvaluator.Assignment;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class PermissionEvaluatorTest {
  private final UUID engineering = UUID.randomUUID();
  private final UUID platform = UUID.randomUUID(); // a sub-department of engineering
  private final UUID sales = UUID.randomUUID();

  private List<Scope> lineageOfPlatform() {
    return List.of(Scope.department(platform), Scope.department(engineering), Scope.TENANT);
  }

  @Test
  void roleAtParentCarriesDownToChildren() {
    var assignments = List.of(new Assignment(Scope.department(engineering), Set.of(Permissions.ORG_MANAGE)));
    assertThat(PermissionEvaluator.allows(assignments, lineageOfPlatform(), Permissions.ORG_MANAGE)).isTrue();
  }

  @Test
  void roleDoesNotCarryUpOrSideways() {
    var assignments = List.of(new Assignment(Scope.department(platform), Set.of(Permissions.ORG_MANAGE)));
    var engineeringLineage = List.of(Scope.department(engineering), Scope.TENANT);
    var salesLineage = List.of(Scope.department(sales), Scope.TENANT);
    assertThat(PermissionEvaluator.allows(assignments, engineeringLineage, Permissions.ORG_MANAGE)).isFalse();
    assertThat(PermissionEvaluator.allows(assignments, salesLineage, Permissions.ORG_MANAGE)).isFalse();
  }

  @Test
  void tenantRoleAppliesEverywhere() {
    var assignments = List.of(new Assignment(Scope.TENANT, Set.of(Permissions.MEMBERS_VIEW)));
    assertThat(PermissionEvaluator.effective(assignments, lineageOfPlatform())).containsExactly(Permissions.MEMBERS_VIEW);
  }

  @Test
  void noAssignmentsMeansNothing() {
    assertThat(PermissionEvaluator.effective(List.of(), lineageOfPlatform())).isEmpty();
  }

  @Test
  void agentGetsTheIntersection() {
    assertThat(PermissionEvaluator.agentAllows(true, true)).isTrue();
    assertThat(PermissionEvaluator.agentAllows(true, false)).isFalse();
    assertThat(PermissionEvaluator.agentAllows(false, true)).isFalse();
  }

  @Test
  void strongestRelationWins() {
    assertThat(PermissionEvaluator.satisfies(List.of("viewer", "editor"), "commenter")).isTrue();
    assertThat(PermissionEvaluator.satisfies(List.of("viewer"), "editor")).isFalse();
    assertThat(PermissionEvaluator.satisfies(List.of(), "viewer")).isFalse();
    assertThatThrownBy(() -> PermissionEvaluator.rank("admin")).isInstanceOf(IllegalArgumentException.class);
  }
}
