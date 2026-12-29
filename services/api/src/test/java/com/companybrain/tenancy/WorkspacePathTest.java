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
    // Links with their own proof (ADR 0052 step 4): a reset token, an event invitation, single sign-on's signed answer.
    assertThat(WorkspacePath.isMachine("/api/v1/auth/password/reset")).isTrue();
    assertThat(WorkspacePath.isMachine("/api/v1/public/events/t")).isTrue();
    for (String sso : new String[] {"start", "callback", "finish", "saml/acs", "saml/metadata"}) {
      assertThat(WorkspacePath.isMachine("/api/v1/auth/sso/" + sso)).as(sso).isTrue();
    }
    assertThat(WorkspacePath.isMachine("/api/v1/auth/password/change")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/auth/sso/status")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/access/sso")).isFalse();
    assertThat(WorkspacePath.isMachine("/api/v1/auth/sso/start/x")).isFalse();
  }

  @Test
  void anIntegrationReturnGoesToTheCompanyItsStateNames() {
    assertThat(WorkspacePath.integrationReturn("/api/v1/integrations/callback/slack", "acme.Ab_-1", "code=c&state=acme.Ab_-1"))
        .isEqualTo("/api/v1/w/acme/integrations/callback/slack?code=c&state=acme.Ab_-1");
    assertThat(WorkspacePath.integrationReturn("/api/v1/integrations/callback/slack", "Ab_-1", "state=Ab_-1")).isNull();
    assertThat(WorkspacePath.integrationReturn("/api/v1/integrations/callback/slack", "ACME.x", "state=ACME.x")).isNull();
    assertThat(WorkspacePath.integrationReturn("/api/v1/integrations/callback/slack", "acme.x/../y", "state=acme.x")).isNull();
    assertThat(WorkspacePath.integrationReturn("/api/v1/integrations/callback/slack", null, null)).isNull();
    assertThat(WorkspacePath.integrationReturn("/api/v1/integrations/slack/connect", "acme.x", "state=acme.x")).isNull();
  }
}
