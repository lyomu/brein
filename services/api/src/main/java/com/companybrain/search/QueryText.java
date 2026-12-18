package com.companybrain.search;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/** Turns what someone typed into a safe Postgres text query: every word, each matched as a prefix. */
final class QueryText {
  static final int MAX_WORDS = 8;
  private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");

  private QueryText() {}

  /** Words in the query, lower-cased, letters and digits only, at most {@link #MAX_WORDS}. */
  static List<String> words(String query) {
    return scan(query, false);
  }

  private static List<String> scan(String query, boolean skipFiller) {
    var out = new ArrayList<String>();
    if (query == null) return out;
    var m = WORD.matcher(query.toLowerCase(java.util.Locale.ROOT));
    while (m.find() && out.size() < MAX_WORDS) {
      String word = m.group();
      if (skipFiller && FILLER.contains(word)) continue;
      out.add(word);
    }
    return out;
  }

  /** Filler words that say nothing about the topic of a question. */
  private static final Set<String> FILLER = Set.of("a", "an", "the", "is", "are", "was", "were", "be", "been", "am", "do", "does",
      "did", "of", "to", "in", "on", "at", "for", "by", "with", "from", "and", "or", "but", "if", "so", "as", "it", "its",
      "this", "that", "these", "those", "what", "whats", "which", "who", "whom", "whose", "when", "where", "why", "how", "can",
      "could", "should", "would", "will", "shall", "may", "might", "must", "i", "me", "my", "we", "our", "us", "you", "your",
      "he", "she", "they", "them", "their", "there", "here", "about", "please", "tell", "show", "give", "find", "any", "some",
      "have", "has", "had", "get", "got", "much", "many", "again", "also", "just", "than", "then", "into", "out", "up");

  /**
   * For a question: its meaningful words, each matched as a prefix, any one of which may match
   * ("what is our leave policy?" becomes "leave:* | policy:*"). Empty when nothing meaningful is left.
   */
  static String tsqueryAny(String question) {
    return String.join(" | ", scan(question, true).stream().distinct().map(w -> w + ":*").toList());
  }

  /** "pri nai" becomes "pri:* & nai:*"; empty when there are no words. */
  static String tsquery(String query) {
    return String.join(" & ", words(query).stream().map(w -> w + ":*").toList());
  }
}
