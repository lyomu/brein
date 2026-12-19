package com.companybrain.apps;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The calculator language: arithmetic over numbers and nothing else. */
class FormulaTest {
  private static double eval(String f) {
    return Formula.evaluate(f, Map.of("price", 12.5, "qty", 4.0));
  }

  @Test
  void doesArithmeticWithPrecedenceBracketsAndFunctions() {
    assertThat(eval("price * qty")).isEqualTo(50.0);
    assertThat(eval("1 + 2 * 3")).isEqualTo(7.0);
    assertThat(eval("(1 + 2) * 3")).isEqualTo(9.0);
    assertThat(eval("2 ^ 3 ^ 2")).isEqualTo(512.0);
    assertThat(eval("-qty + 10")).isEqualTo(6.0);
    assertThat(eval("round(price / 3, 2)")).isEqualTo(4.17);
    assertThat(eval("max(1, qty, 3) - min(5, 2) + abs(-1)")).isEqualTo(3.0);
  }

  @Test
  void divisionByZeroIsNotANumberNotACrash() {
    assertThat(eval("1 / 0")).isNaN();
  }

  @Test
  void refusesAnythingElse() {
    for (String bad : new String[] {"", "1 +", "(1", "1 )", "foo", "sqrt(4)", "price.toString()", "Runtime.getRuntime()", "1; 2", "'a'", "a b", "((((((((((((((((((((((((((((((((((((((((((1))))))))))))))))))))))))))))))))))))))))))"}) {
      assertThatThrownBy(() -> eval(bad)).as(bad).isInstanceOf(Formula.FormulaException.class);
    }
    assertThatThrownBy(() -> Formula.check("price * nope", Set.of("price"))).hasMessageContaining("Unknown name nope");
    assertThatThrownBy(() -> Formula.check("x".repeat(301), Set.of("x"))).hasMessageContaining("at most");
  }
}
