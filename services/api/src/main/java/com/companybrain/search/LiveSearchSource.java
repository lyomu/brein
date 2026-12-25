package com.companybrain.search;

import java.util.List;
import java.util.UUID;

/**
 * Records a module searches itself at query time instead of copying into the shared index, because
 * who may open them changes too often or they are too private to copy (mail). Implementations apply
 * their own access rules for the person. Results appear in a person's search only: never in
 * {@link Search#passages}, so they never reach an AI prompt through search.
 */
public interface LiveSearchSource {
  /** The result type this source returns, e.g. "mail". */
  String type();

  /** What this person may open that matches, best first, at most {@code limit}. */
  List<Search.SearchResult> find(UUID membershipId, String query, int limit);
}
