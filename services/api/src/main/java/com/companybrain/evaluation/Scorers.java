package com.companybrain.evaluation;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The measures. They are plain, explainable word-matching, not a second model grading the first:
 * the same input always scores the same, so a score moving means the model moved. They are strict
 * on purpose where it matters (a number the sources do not contain) and cannot judge paraphrase
 * well, so a low score is a prompt to look, not a verdict.
 */
final class Scorers {
  private Scorers() {}

  private static final Pattern CITATION = Pattern.compile("\\[(\\d+(?:\\s*,\\s*\\d+)*)]");
  private static final Set<String> FILLER = Set.of("the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "was", "were", "be", "it", "this",
      "that", "with", "as", "at", "by", "from", "you", "your", "can", "will", "per", "has", "have", "not", "no", "if", "than", "then", "but", "so");

  /** One sentence of an answer with the source numbers it cites. */
  record Claim(String text, List<Integer> cites) {}

  static List<Claim> claims(String answer) {
    var out = new ArrayList<Claim>();
    for (String line : answer.split("\\R")) {
      for (String sentence : line.split("(?<=[.!?])\\s+")) {
        String t = sentence.strip();
        if (t.startsWith("- ")) t = t.substring(2);
        if (words(strip(t)).size() < 3) continue; // too short to be a claim
        var cites = new ArrayList<Integer>();
        var m = CITATION.matcher(t);
        while (m.find()) for (String n : m.group(1).split(",")) cites.add(Integer.parseInt(n.strip()));
        out.add(new Claim(strip(t), cites));
      }
    }
    return out;
  }

  private static String strip(String t) {
    return CITATION.matcher(t).replaceAll("").replaceAll("\\s+", " ").strip();
  }

  static Set<String> words(String text) {
    var out = new LinkedHashSet<String>();
    for (String w : text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
      if (w.length() > 1 && !FILLER.contains(w)) out.add(w);
    }
    return out;
  }

  /** The share of a claim's content words that the given source text contains. */
  static double support(String claim, String sourceText) {
    var c = words(claim);
    if (c.isEmpty()) return 1;
    var s = words(sourceText);
    long hit = c.stream().filter(s::contains).count();
    return (double) hit / c.size();
  }

  record Score(double value, List<String> notes) {}

  /** How much of the answer the sources back up. A claim counts as grounded when most of its content words, and every number in it, appear in the cited sources (or in any source when it cites none). */
  static Score groundedness(String answer, List<String> sources) {
    var claims = claims(answer);
    if (claims.isEmpty()) return new Score(0, List.of("The answer makes no claims."));
    var notes = new ArrayList<String>();
    int ok = 0;
    for (var c : claims) {
      String cited = c.cites().stream().filter(n -> n >= 1 && n <= sources.size()).map(n -> sources.get(n - 1)).reduce("", (a, b) -> a + " " + b);
      final String pool = cited.isBlank() ? String.join(" ", sources) : cited;
      var poolWords = words(pool);
      boolean numbers = words(c.text()).stream().filter(w -> w.chars().anyMatch(Character::isDigit)).allMatch(poolWords::contains);
      if (support(c.text(), pool) >= 0.6 && numbers) ok++;
      else notes.add("Not backed by the sources: \"" + shorten(c.text()) + "\"");
    }
    return new Score((double) ok / claims.size(), notes);
  }

  /** Whether the citations are real and point at a source that says it. Every claim must cite, every cited number must exist, and the cited source must support the claim. */
  static Score citations(String answer, List<String> sources) {
    var claims = claims(answer);
    if (claims.isEmpty()) return new Score(0, List.of("The answer makes no claims."));
    var notes = new ArrayList<String>();
    int ok = 0;
    for (var c : claims) {
      if (c.cites().isEmpty()) {
        notes.add("No citation: \"" + shorten(c.text()) + "\"");
        continue;
      }
      var bad = c.cites().stream().filter(n -> n < 1 || n > sources.size()).toList();
      if (!bad.isEmpty()) {
        notes.add("Cites source " + bad.getFirst() + ", which does not exist.");
        continue;
      }
      boolean backed = c.cites().stream().anyMatch(n -> support(c.text(), sources.get(n - 1)) >= 0.5);
      if (backed) ok++;
      else notes.add("Cited source does not say this: \"" + shorten(c.text()) + "\"");
    }
    return new Score((double) ok / claims.size(), notes);
  }

  static Set<Integer> citedNumbers(String answer) {
    var out = new LinkedHashSet<Integer>();
    var m = CITATION.matcher(answer);
    while (m.find()) for (String n : m.group(1).split(",")) out.add(Integer.parseInt(n.strip()));
    return out;
  }

  private static String shorten(String s) {
    return s.length() <= 90 ? s : s.substring(0, 90) + "…";
  }
}
