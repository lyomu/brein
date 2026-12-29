package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class WorkspacePathTest {
  @Test
  void splitsTheCompanyFromTheOperation() {
    assertThat(WorkspacePath.split("/api/v1/w/acme/departments")).containsExactly("acme", "/api/v1/departments");
    assertThat(WorkspacePath.split("/api/v1/w/acme-2/work/tasks/1/comments")).containsExactly("acme-2", "/api/v1/work/tasks/1/comments");
    assertThat(WorkspacePath.split("/api/v1/w/a")).containsExactly("a", "/api/v1");
  }

  @ParameterizedTest
  @ValueSource(strings = {"/api/v1/w//departments", "/api/v1/w/ACME/departments", "/api/v1/w/acme%2F/departments",
      "/api/v1/w/acme;x=1/departments", "/api/v1/w/-acme/departments", "/api/v1/w/acme-/departments", "/api/v1/w/..",
      "/api/v1/w/ac.me/departments", "/api/v1/w/acme/../other/departments", "/api/v1/w/acme/./departments", "/api/v1/w/acme//departments",
      "/api/v1/w/acme/%2e%2e/departments", "/api/v1/w/acme/x;y", "/api/v1/w/acme/a%2Fb", "/api/v1/w/acme/..", "/api/v1/departments", "/api/v1/w/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/departments"})
  void refusesNamesSignUpNeverAllows(String uri) {
    assertThat(WorkspacePath.split(uri)).isNull();
  }

  @Test
  void onlyCallersWithTheirOwnProofSkipTheMembershipCheck() {
    assertThat(WorkspacePath.isMachine("/api/v1/scim/v2/Users")).isTrue();
    assertThat(WorkspacePath.isMachine("/api/v1/webhooks/git/1")).isTrue();
    assertThat(WorkspacePath.isMachine("/api/v1/invitations/t/accept")).isTrue();
    assertThat(WorkspacePath.isMachine("/api/v1/invitations/t/preview")).isTrue();
    assertThat(WorkspacePath.isMachine("/api/v1/invitations")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/invitations/some-id")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/invitations/some-id/resend")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/departments")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/auth/me")).isFalse();
  }
}
