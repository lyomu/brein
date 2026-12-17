package com.companybrain.search;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** Turns what someone typed into a safe Postgres text query: every word, each matched as a prefix. */
final class QueryText {
  static final int MAX_WORDS = 8;
  private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");

  private QueryText() {}

  /** Words in the query, lower-cased, letters and digits only, at most {@link #MAX_WORDS}. */
  static List<String> words(String query) {
    var out = new ArrayList<String>();
    if (query == null) return out;
    var m = WORD.matcher(query.toLowerCase(java.util.Locale.ROOT));
    while (m.find() && out.size() < MAX_WORDS) out.add(m.group());
    return out;
  }

  /** "pri nai" becomes "pri:* & nai:*"; empty when there are no words. */
  static String tsquery(String query) {
    return String.join(" & ", words(query).stream().map(w -> w + ":*").toList());
  }
}
