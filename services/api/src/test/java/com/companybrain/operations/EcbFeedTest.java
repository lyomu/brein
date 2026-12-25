package com.companybrain.operations;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** Reading the ECB's daily reference-rate file. */
class EcbFeedTest {
  @Test
  void readsTheDayAndEveryRateButTheEuro() {
    var xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
          <Cube><Cube time="2026-12-24">
            <Cube currency="USD" rate="1.0412"/><Cube currency="JPY" rate="163.25"/><Cube currency="EUR" rate="1"/><Cube currency="GBP" rate="0.83"/>
          </Cube></Cube>
        </gesmes:Envelope>""";
    var day = EcbFeed.parse(xml).orElseThrow();
    assertThat(day.date()).isEqualTo(LocalDate.of(2026, 12, 24));
    assertThat(day.perEur()).containsOnlyKeys("USD", "JPY", "GBP");
    assertThat(day.perEur().get("JPY")).isEqualByComparingTo(new BigDecimal("163.25"));
  }

  @Test
  void anythingElseIsIgnored() {
    assertThat(EcbFeed.parse(null)).isEmpty();
    assertThat(EcbFeed.parse("<html>Service unavailable</html>")).isEmpty();
    assertThat(EcbFeed.parse("<Cube time='2026-12-24'></Cube>")).isEmpty(); // a day with no rates
    assertThat(EcbFeed.parse("<Cube time='2026-12-24'><Cube currency='USD' rate='0'/><Cube currency='usd' rate='1.1'/></Cube>")).isEmpty();
    assertThat(EcbFeed.parse("<Cube time='2026-12-24'>" + "x".repeat(EcbFeed.MAX_BYTES) + "</Cube>")).isEmpty();
  }
}
