package com.companybrain.search;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Merges ranked lists (full-text and meaning-based) with reciprocal rank fusion: each item scores
 * the sum of 1 / (K + rank) over the lists it appears in. Ties keep the first list's order.
 */
final class RankFusion {
  static final int K = 60;

  private RankFusion() {}

  @SafeVarargs
  static List<UUID> fuse(int limit, List<UUID>... rankings) {
    Map<UUID, Double> score = new HashMap<>();
    var order = new LinkedHashSet<UUID>();
    for (List<UUID> ranking : rankings) {
      for (int i = 0; i < ranking.size(); i++) {
        score.merge(ranking.get(i), 1.0 / (K + i + 1), Double::sum);
        order.add(ranking.get(i));
      }
    }
    var ids = new ArrayList<>(order);
    ids.sort((a, b) -> Double.compare(score.get(b), score.get(a)));
    return ids.subList(0, Math.min(limit, ids.size()));
  }
}
