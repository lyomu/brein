package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * The menu layout a person saves (B3-7): it follows them to another device, a second company keeps
 * its own, reset brings back the default, and nobody else can read or change it.
 */
class MemberPreferencesIT extends IntegrationTest {
  private static final String APP = "app.localhost:3000";

  private static String w(String slug, String apiPath) {
    return "/api/v1/w/" + slug + apiPath.substring("/api/v1".length());
  }

  private Browser device(String email, String slug) {
    var browser = browser(APP);
    assertThat(browser.post("/api/v1/auth/login", Map.of("email", email, "password", "another long password")).status()).isEqualTo(200);
    assertThat(browser.post("/api/v1/auth/open", Map.of("slug", slug)).status()).isEqualTo(200);
    return browser;
  }

  @Test
  void aSavedLayoutFollowsThePersonAndEachCompanyKeepsItsOwn() {
    var a = signUp("nav-a");
    var b = signUp("nav-b");
    String email = "navigator@" + a.slug() + ".example.com";
    invite(a, email, "member", null);
    invite(b, email, "member", null);
    String nav = "/api/v1/preferences/navigation";

    var laptop = device(email, a.slug());
    var layout = Map.of("order", List.of("work", "overview", "mail"), "hidden", List.of("insights", "workforce"));
    var saved = laptop.put(w(a.slug(), nav), layout);
    assertThat(saved.status()).isEqualTo(200);

    // Another device, same company: the same layout.
    var phone = device(email, a.slug());
    var there = phone.get(w(a.slug(), nav)).body();
    assertThat(there.path("order").toString()).isEqualTo("[\"work\",\"overview\",\"mail\"]");
    assertThat(there.path("hidden").toString()).contains("insights", "workforce");

    // The second company starts from the default.
    assertThat(phone.post("/api/v1/auth/open", Map.of("slug", b.slug())).status()).isEqualTo(200);
    assertThat(phone.get(w(b.slug(), nav)).body().path("hidden").size()).isZero();

    // Someone else in the company sees only their own.
    assertThat(a.owner().get(nav).body().path("hidden").size()).isZero();

    // Reset brings back the default everywhere.
    assertThat(laptop.delete(w(a.slug(), nav)).status()).isEqualTo(200);
    assertThat(phone.get(w(a.slug(), nav)).body().path("order").size()).isZero();
  }

  @Test
  void aLayoutThatIsNotJustAreaNamesIsRefused() {
    var a = signUp("nav-bad");
    var res = a.owner().put("/api/v1/preferences/navigation", Map.of("order", List.of("<script>"), "hidden", List.of()));
    assertThat(res.status()).isEqualTo(400);
  }
}
