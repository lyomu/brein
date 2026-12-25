package com.companybrain.business;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.companybrain.shared.ApiException;
import org.junit.jupiter.api.Test;

/** Tax on an order or invoice: basis points of the net amount, rounded half up to the cent. */
class ProcurementTaxTest {
  @Test
  void roundsHalfUpToTheCent() {
    assertThat(Procurement.tax(10000, 2000)).isEqualTo(2000);
    assertThat(Procurement.tax(12345, 1950)).isEqualTo(2407); // 2407.275
    assertThat(Procurement.tax(1, 5000)).isEqualTo(1); // 0.5 rounds up
    assertThat(Procurement.tax(99999, 0)).isZero();
  }

  @Test
  void ratesOutsideZeroToAHundredPercentAreRefused() {
    assertThatThrownBy(() -> Procurement.tax(100, -1)).isInstanceOf(ApiException.class);
    assertThatThrownBy(() -> Procurement.tax(100, 10001)).isInstanceOf(ApiException.class);
  }
}
