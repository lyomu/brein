package com.companybrain.operations;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Fetches the European Central Bank's daily euro reference rates (public, no key) and stores them for
 * {@link FxRates}. The address is fixed by configuration, never by a workspace, and nothing about any
 * workspace is sent. A failed fetch keeps the rates already stored and is tried again next time.
 */
@Component
@ConditionalOnProperty(name = "cb.fx.worker-enabled", havingValue = "true")
class EcbFeed {
  private static final Logger log = LoggerFactory.getLogger(EcbFeed.class);
  private static final HttpClient CLIENT = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NORMAL).build();
  private static final Pattern DAY = Pattern.compile("<Cube\\s+time=['\"](\\d{4}-\\d{2}-\\d{2})['\"]");
  private static final Pattern RATE = Pattern.compile("<Cube\\s+currency=['\"]([A-Z]{3})['\"]\\s+rate=['\"]([0-9]+(?:\\.[0-9]+)?)['\"]");
  static final int MAX_BYTES = 200_000;

  private final FxRates rates;
  private final URI url;

  EcbFeed(FxRates rates, @Value("${cb.fx.ecb-url:https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml}") String url) {
    this.rates = rates;
    this.url = URI.create(url);
  }

  /** One day of rates: how many units of each currency one euro buys. */
  record Day(LocalDate date, Map<String, BigDecimal> perEur) {}

  /** Reads the ECB's daily file. Returns empty when it doesn't look like one. */
  static java.util.Optional<Day> parse(String xml) {
    if (xml == null || xml.length() > MAX_BYTES) return java.util.Optional.empty();
    var day = DAY.matcher(xml);
    if (!day.find()) return java.util.Optional.empty();
    var out = new LinkedHashMap<String, BigDecimal>();
    var m = RATE.matcher(xml);
    while (m.find()) {
      var rate = new BigDecimal(m.group(2));
      if (rate.signum() > 0 && !"EUR".equals(m.group(1))) out.put(m.group(1), rate);
    }
    return out.isEmpty() ? java.util.Optional.empty() : java.util.Optional.of(new Day(LocalDate.parse(day.group(1)), out));
  }

  @Scheduled(fixedDelayString = "${cb.fx.poll-millis:21600000}", initialDelayString = "${cb.fx.initial-millis:60000}")
  void tick() {
    try {
      var res = CLIENT.send(HttpRequest.newBuilder(url).timeout(Duration.ofSeconds(20)).header("Accept", "application/xml").GET().build(), HttpResponse.BodyHandlers.ofString());
      if (res.statusCode() != 200) {
        log.warn("ECB rates: the feed answered {}", res.statusCode());
        return;
      }
      var day = parse(res.body());
      if (day.isEmpty()) {
        log.warn("ECB rates: the feed didn't contain rates");
        return;
      }
      int changed = rates.storeEcb(day.get().date(), day.get().perEur());
      log.info("ECB rates for {}: {} currencies, {} new", day.get().date(), day.get().perEur().size(), changed);
    } catch (java.io.IOException | RuntimeException e) {
      log.warn("ECB rates: fetch failed, keeping the last rates: {}", e.toString());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }
}
