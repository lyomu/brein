package com.companybrain.realtime;

import com.companybrain.shared.CurrentUser;
import com.companybrain.tenancy.TenantDirectory;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class RealtimeController {
  record Token(String token, int expiresIn) {}

  private final ChatTokens tokens;
  private final TenantDirectory tenants;

  RealtimeController(ChatTokens tokens, TenantDirectory tenants) {
    this.tokens = tokens;
    this.tenants = tenants;
  }

  /** A one-minute token to open the chat socket; request a fresh one for each connection. */
  @PostMapping("/api/v1/realtime/token")
  Token token() {
    var me = CurrentUser.require();
    var tenant = tenants.findById(me.tenantId()).orElseThrow();
    return new Token(tokens.issue(me, tenant.slug()), tokens.ttlSeconds());
  }
}
