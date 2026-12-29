package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.companybrain.shared.Mailer;
import com.companybrain.support.IntegrationTest;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.mockito.ArgumentCaptor;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

/**
 * ADR 0052 step 4: links the server sends out (emails, sign-up, callbacks) open the right company on the shared
 * address, and the token in each link, not the company in its path, is what lets it in.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class SharedLinksIT extends IntegrationTest {
  private static final String APP = "app.localhost:3000";
  private static final String APP_URL = "http://" + APP;

  @MockitoSpyBean Mailer mailer;

  private Workspace a;
  private Workspace b;

  @BeforeAll
  void twoCompanies() {
    a = signUp("sla");
    b = signUp("slb");
  }

  private static String w(String slug, String apiPath) {
    return "/api/v1/w/" + slug + apiPath.substring("/api/v1".length());
  }

  @Test
  void signUpHandsOffToTheSharedAddress() {
    String slug = unique("slh");
    var res = browser("localhost").post("/api/v1/auth/signup", Map.of(
        "organisationName", "Org " + slug, "subdomain", slug, "name", "Amara Okafor", "email", "owner@" + slug + ".example.com",
        "password", "correct horse battery staple"));
    assertThat(res.status()).isEqualTo(201);
    String url = res.text("url");
    assertThat(url).startsWith(APP_URL + "/signin?handoff=").endsWith("&next=%2Fw%2F" + slug);
    String token = url.replaceAll(".*handoff=([^&]+).*", "$1");

    var person = browser(APP);
    var done = person.post("/api/v1/auth/handoff", Map.of("token", token));
    assertThat(done.status()).isEqualTo(200);
    assertThat(done.body().path("mfaRequired").asBoolean()).isFalse();
    assertThat(person.post("/api/v1/auth/open", Map.of("slug", slug)).status()).isEqualTo(200);
    assertThat(person.get(w(slug, "/api/v1/auth/me")).body().path("tenant").path("slug").asString()).isEqualTo(slug);
    // A hand-off works once.
    assertThat(browser(APP).post("/api/v1/auth/handoff", Map.of("token", token)).status()).isEqualTo(401);
  }

  @Test
  void anInvitationOpensUnderItsCompanyPath() {
    String email = "joiner@" + a.slug() + ".example.com";
    var created = a.owner().post("/api/v1/invitations", Map.of("email", email, "kind", "member"));
    assertThat(created.status()).isEqualTo(201);
    String link = created.text("link");
    assertThat(link).startsWith(APP_URL + "/w/" + a.slug() + "/invite/");
    String token = link.replaceAll(".*/invite/", "");

    var person = browser(APP);
    // The token belongs to company A: under B's path it is unknown, and with no company it isn't a company call at all.
    assertThat(person.get(w(b.slug(), "/api/v1/invitations/" + token + "/preview")).status()).isIn(400, 404, 410);
    assertThat(person.get(w(a.slug(), "/api/v1/invitations/" + token + "/preview")).body().path("email").asString()).isEqualTo(email);

    var accepted = person.post(w(a.slug(), "/api/v1/invitations/" + token + "/accept"), Map.of("name", "Kofi Mensah", "password", "another long password"));
    assertThat(accepted.status()).isEqualTo(200);
    assertThat(accepted.body().path("mfaRequired").asBoolean()).isFalse();
    // Accepting signs the person in on the shared address; the company's page then opens it.
    assertThat(person.get("/api/v1/auth/account").body().path("user").path("email").asString()).isEqualTo(email);
    assertThat(person.post("/api/v1/auth/open", Map.of("slug", a.slug())).status()).isEqualTo(200);
    assertThat(person.get(w(a.slug(), "/api/v1/auth/me")).body().path("user").path("email").asString()).isEqualTo(email);
    assertThat(person.get(w(b.slug(), "/api/v1/auth/me")).status()).isEqualTo(404);
  }

  @Test
  void aPasswordResetNeedsNoCompanyToAskAndOpensUnderOneToSet() {
    String email = "resetter@" + a.slug() + ".example.com";
    invite(a, email, "member", null);
    invite(b, email, "member", null);

    clearInvocations(mailer);
    assertThat(browser(APP).post("/api/v1/auth/password/forgot", Map.of("email", "nobody-at-all@example.com")).status()).isEqualTo(202);
    verify(mailer, never()).send(eq("nobody-at-all@example.com"), anyString(), anyString());

    assertThat(browser(APP).post("/api/v1/auth/password/forgot", Map.of("email", email)).status()).isEqualTo(202);
    var body = ArgumentCaptor.forClass(String.class);
    verify(mailer, atLeastOnce()).send(eq(email), anyString(), body.capture());
    String link = body.getValue().replaceAll("(?s).*?(http\\S+reset-password\\?token=\\S+).*", "$1");
    assertThat(link).matches(java.util.regex.Pattern.quote(APP_URL + "/w/") + "sl[ab][a-z0-9-]*/reset-password\\?token=.+");
    String slug = link.replaceAll(".*/w/([^/]+)/reset-password.*", "$1");
    String token = URLDecoder.decode(link.replaceAll(".*token=", ""), StandardCharsets.UTF_8);

    var setter = browser(APP);
    String other = slug.equals(a.slug()) ? b.slug() : a.slug();
    assertThat(setter.post(w(other, "/api/v1/auth/password/reset"), Map.of("token", token, "password", "a brand new long password")).status())
        .as("the link belongs to one company's records").isEqualTo(400);
    assertThat(setter.post(w(slug, "/api/v1/auth/password/reset"), Map.of("token", token, "password", "a brand new long password")).status())
        .isEqualTo(204);
    // The new password is the person's, so it works for every company.
    var person = browser(APP);
    assertThat(person.post("/api/v1/auth/login", Map.of("email", email, "password", "a brand new long password")).status()).isEqualTo(200);
    assertThat(person.post("/api/v1/auth/open", Map.of("slug", a.slug())).status()).isEqualTo(200);
    assertThat(person.post("/api/v1/auth/open", Map.of("slug", b.slug())).status()).isEqualTo(200);
  }

  @Test
  void workspaceLinksPointAtTheSharedAddress() {
    var me = a.owner().get("/api/v1/auth/me").body();
    assertThat(me.path("workspaces").get(0).path("url").asString()).isEqualTo(APP_URL + "/w/" + a.slug());
    var sso = a.owner().get("/api/v1/access/sso").body();
    String api = APP_URL + "/api/v1/w/" + a.slug();
    assertThat(sso.path("redirectUri").asString()).isEqualTo(api + "/auth/sso/callback");
    assertThat(sso.path("acsUrl").asString()).isEqualTo(api + "/auth/sso/saml/acs");
    assertThat(sso.path("scimBaseUrl").asString()).isEqualTo(api + "/scim/v2");
  }

  @Test
  void anIntegrationProviderReturnsToTheCompanyItsStateNames() {
    var browser = browser(APP);
    browser.get("/api/v1/integrations/callback/slack?code=c1&state=" + a.slug() + ".AbC_-123");
    assertThat(browser.lastLocation()).isEqualTo(w(a.slug(), "/api/v1/integrations/callback/slack") + "?code=c1&state=" + a.slug() + ".AbC_-123");
    // There, a stranger is refused like anywhere else on a company's path.
    assertThat(browser.get(w(a.slug(), "/api/v1/integrations/callback/slack?code=c1&state=" + a.slug() + ".AbC_-123")).status()).isEqualTo(404);
    // A state that names no company, or the callback anywhere else, goes nowhere.
    assertThat(browser(APP).get("/api/v1/integrations/callback/slack?code=c1&state=nocompany").status()).isEqualTo(404);
    assertThat(browser(APP).get("/api/v1/integrations/callback/slack?code=c1").status()).isEqualTo(404);
  }

  @Test
  void anEventInvitationAnswersUnderItsCompanyPathOnly() {
    var guest = browser(APP);
    assertThat(guest.get(w(a.slug(), "/api/v1/public/events/not-a-real-token")).status()).isEqualTo(404);
    assertThat(guest.get(w("no-such-company-here", "/api/v1/public/events/not-a-real-token")).status()).isEqualTo(404);
  }

  @Test
  void singleSignOnStartsOnlyWhereItIsSetUp() {
    // Not set up: the same answer as for anything missing. Starting needs no session and opens nothing.
    var browser = browser(APP);
    assertThat(browser.get(w(a.slug(), "/api/v1/auth/sso/start")).status()).isEqualTo(404);
    assertThat(browser.get("/api/v1/auth/account").status()).isEqualTo(401);
    // An answer collected with no ticket, or a ticket the browser didn't earn, signs nobody in.
    browser.get(w(a.slug(), "/api/v1/auth/sso/finish?ticket=made-up"));
    assertThat(browser.lastLocation()).isEqualTo("/signin?sso=failed");
    assertThat(browser.get("/api/v1/auth/account").status()).isEqualTo(401);
  }
}
