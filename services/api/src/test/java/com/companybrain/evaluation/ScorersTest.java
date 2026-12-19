package com.companybrain.evaluation;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

/** The measures themselves: what they accept and what they catch. */
class ScorersTest {
  private static final List<String> SOURCES = List.of(
      "Refunds above 500 dollars need approval from a finance manager. Refunds up to 500 dollars may be approved by the support lead.",
      "The Nairobi office opens at 8am and closes at 6pm on weekdays.");

  @Test
  void aSupportedCitedAnswerScoresFull() {
    String answer = "A finance manager must approve refunds above 500 dollars [1].\nThe Nairobi office opens at 8am on weekdays [2].";
    assertThat(Scorers.groundedness(answer, SOURCES).value()).isEqualTo(1.0);
    assertThat(Scorers.citations(answer, SOURCES).value()).isEqualTo(1.0);
  }

  @Test
  void aNumberTheSourcesDoNotContainIsCaught() {
    var g = Scorers.groundedness("Refunds above 900 dollars need approval from a finance manager [1].", SOURCES);
    assertThat(g.value()).isZero();
    assertThat(g.notes()).anyMatch(n -> n.contains("Not backed"));
  }

  @Test
  void aMadeUpClaimWithANonexistentCitationFailsBoth() {
    String answer = "The chief executive approves every refund within three days [3].";
    assertThat(Scorers.groundedness(answer, SOURCES).value()).isZero();
    var c = Scorers.citations(answer, SOURCES);
    assertThat(c.value()).isZero();
    assertThat(c.notes()).anyMatch(n -> n.contains("does not exist"));
  }

  @Test
  void aTrueClaimCitingTheWrongSourceOrNoneIsCaught() {
    assertThat(Scorers.citations("The Nairobi office opens at 8am on weekdays [1].", SOURCES).notes()).anyMatch(n -> n.contains("does not say this"));
    assertThat(Scorers.citations("The Nairobi office opens at 8am on weekdays.", SOURCES).notes()).anyMatch(n -> n.contains("No citation"));
  }

  @Test
  void anEmptyAnswerScoresZero() {
    assertThat(Scorers.groundedness("", SOURCES).value()).isZero();
    assertThat(Scorers.citedNumbers("See [1] and [2, 4].")).containsExactly(1, 2, 4);
  }
}
