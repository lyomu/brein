package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.shared.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class SlugRulesTest {
  @Test
  void normalisesCaseAndSpace() {
    assertThat(SlugRules.normalise("  Acme-Labs ")).isEqualTo("acme-labs");
  }

  @ParameterizedTest
  @ValueSource(strings = {"a", "-acme", "acme-", "ac_me", "ac.me", "ácme", "this-subdomain-is-far-too-long-to-be-accepted-here"})
  void rejectsInvalid(String slug) {
    assertThatThrownBy(() -> SlugRules.normalise(slug)).isInstanceOf(ApiException.class);
  }

  @ParameterizedTest
  @ValueSource(strings = {"admin", "api", "www", "chat", "platform"})
  void rejectsReserved(String slug) {
    assertThatThrownBy(() -> SlugRules.normalise(slug))
        .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo("subdomain_taken"));
  }
}
