package com.companybrain.search;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class RankFusionTest {
  private final UUID a = UUID.randomUUID();
  private final UUID b = UUID.randomUUID();
  private final UUID c = UUID.randomUUID();
  private final UUID d = UUID.randomUUID();

  @Test
  void itemsFoundBothWaysRiseToTheTop() {
    assertThat(RankFusion.fuse(10, List.of(a, b, c), List.of(c, d))).containsExactly(c, a, b, d);
  }

  @Test
  void aSingleListKeepsItsOrderAndTheLimitApplies() {
    assertThat(RankFusion.fuse(2, List.of(a, b, c), List.of())).containsExactly(a, b);
  }

  @Test
  void tiesKeepTheFirstListsOrder() {
    assertThat(RankFusion.fuse(10, List.of(a), List.of(b))).containsExactly(a, b);
  }
}
