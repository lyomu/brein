package com.companybrain.search;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class QueryTextTest {
  @Test
  void everyWordBecomesAPrefixMatch() {
    assertThat(QueryText.tsquery("Pri  Nairobi")).isEqualTo("pri:* & nairobi:*");
  }

  @Test
  void operatorsAndPunctuationCannotReachTheQuery() {
    assertThat(QueryText.tsquery("a & !b | (c:*) <-> 'd'")).isEqualTo("a:* & b:* & c:* & d:*");
    assertThat(QueryText.tsquery("  ¿?! ")).isEmpty();
    assertThat(QueryText.tsquery(null)).isEmpty();
  }

  @Test
  void keepsLettersFromEveryLanguageAndCapsTheWordCount() {
    assertThat(QueryText.words("Zoë Ndlovu 東京")).containsExactly("zoë", "ndlovu", "東京");
    assertThat(QueryText.words("a b c d e f g h i j")).hasSize(QueryText.MAX_WORDS);
  }
}
