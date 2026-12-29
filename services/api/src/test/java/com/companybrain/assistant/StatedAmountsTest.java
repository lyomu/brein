package com.companybrain.assistant;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/** An amount on an AI card must be in the person's own words (AA-1 part 4). */
class StatedAmountsTest {
  @Test
  void findsAmountsWrittenInTheUsualWays() {
    assertThat(AssistantActions.stated("claim 45.50 for lunch", new BigDecimal("45.5"))).isTrue();
    assertThat(AssistantActions.stated("order chairs for 1,200 on ops", new BigDecimal("1200"))).isTrue();
    assertThat(AssistantActions.stated("order chairs for 1'200", new BigDecimal("1200.00"))).isTrue();
    assertThat(AssistantActions.stated("taxi 12, parking 40", new BigDecimal("40"))).isTrue();
  }

  @Test
  void refusesAnAmountThePersonDidNotSay() {
    assertThat(AssistantActions.stated("claim my lunch with the client", new BigDecimal("52.40"))).isFalse();
    assertThat(AssistantActions.stated("claim 45.50 for lunch", new BigDecimal("45.05"))).isFalse();
    assertThat(AssistantActions.stated("two taxis of 20 each", new BigDecimal("40"))).isFalse();
  }
}
