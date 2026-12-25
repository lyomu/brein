package com.companybrain.tenancy;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

/** A flag rolled out to a percentage keeps every workspace in the same group as the percentage grows (ADR 0041). */
class EntitlementsTest {
  @Test
  void aWorkspaceKeepsItsPlaceAsAPercentageGrowsAndThePlacesAreSpreadEvenly() {
    var ids = IntStream.range(0, 4000).mapToObj(i -> UUID.randomUUID()).toList();
    for (var id : ids) assertThat(Entitlements.bucket("studio", id)).isEqualTo(Entitlements.bucket("studio", id)).isBetween(0, 99);
    long at10 = ids.stream().filter(id -> Entitlements.bucket("studio", id) < 10).count();
    long at50 = ids.stream().filter(id -> Entitlements.bucket("studio", id) < 50).count();
    assertThat(at10).isBetween(280L, 520L);
    assertThat(at50).isBetween(1800L, 2200L);
    // a different flag puts workspaces in different places, so one flag's early group isn't every flag's
    long both = ids.stream().filter(id -> Entitlements.bucket("studio", id) < 10 && Entitlements.bucket("agents", id) < 10).count();
    assertThat(both).isLessThan(at10 / 2);
  }
}
