package com.companybrain;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** Searches, exports and AI calls have a per-person allowance per minute (ADR 0036). */
@TestPropertySource(properties = {"cb.rate-limit.search-per-minute=3", "cb.rate-limit.export-per-minute=2"})
class RateLimitIT extends IntegrationTest {
  @Test
  void aPersonWhoSearchesTooOftenIsSlowedDownAndOthersAreNotAffected() {
    var ws = signUp("ratelimit");
    var kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    var statuses = new ArrayList<Integer>();
    for (int i = 0; i < 12; i++) statuses.add(ws.owner().raw("GET", "/api/v1/search?q=plan", null).status());
    assertThat(statuses.get(0)).isEqualTo(200);
    // Twelve in a row exceed three in any single minute, even if the minute changes in the middle.
    assertThat(statuses).contains(429);
    var refused = ws.owner().raw("GET", "/api/v1/search?q=plan", null);
    if (refused.status() == 429) assertThat(refused.text()).contains("rate_limited");
    // Someone else has their own allowance
    assertThat(kofi.raw("GET", "/api/v1/search?q=plan", null).status()).isEqualTo(200);
    // Other endpoints are untouched
    assertThat(ws.owner().get("/api/v1/members").status()).isEqualTo(200);
  }

  @Test
  void exportsHaveTheirOwnSmallerAllowance() {
    var ws = signUp("ratelimit-export");
    var statuses = new ArrayList<Integer>();
    for (int i = 0; i < 8; i++) statuses.add(ws.owner().raw("GET", "/api/v1/governance/export/me", null).status());
    assertThat(statuses).contains(429);
    assertThat(statuses.get(0)).isEqualTo(200);
  }
}
