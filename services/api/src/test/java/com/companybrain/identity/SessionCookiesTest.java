package com.companybrain.identity;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** ADR 0052 point 9: a support session's cookie is its own, and only its company's support path gets it. */
class SessionCookiesTest {
  private final SessionCookies.Resolver resolver =
      (SessionCookies.Resolver) new SessionCookies().httpSessionIdResolver("CB_SESSION", true);

  private static MockHttpServletRequest request(String uri) {
    var r = new MockHttpServletRequest("GET", uri);
    r.setCookies(new Cookie("CB_SESSION", "dXN1YWw"), new Cookie("CB_SUPPORT", "support-id"));
    return r;
  }

  @Test
  void aSupportPathReadsOnlyTheSupportCookie() {
    assertThat(resolver.resolveSessionIds(request("/api/v1/s/acme/work/projects"))).containsExactly("support-id");
    assertThat(resolver.resolveSessionIds(request("/api/v1/w/acme/work/projects"))).containsExactly("usual");
    assertThat(resolver.resolveSessionIds(request("/api/v1/auth/account"))).containsExactly("usual");
    assertThat(resolver.resolveSessionIds(request("/api/v1/s/ACME/x"))).containsExactly("usual");
  }

  @Test
  void theSupportCookieIsSentOnlyToItsCompanysSupportPath() {
    var res = new MockHttpServletResponse();
    resolver.setSessionId(request("/api/v1/s/acme/support/enter"), res, "new-id");
    String cookie = res.getHeader("Set-Cookie");
    assertThat(cookie).startsWith("CB_SUPPORT=new-id").contains("Path=/api/v1/s/acme").contains("HttpOnly").contains("Secure").contains("SameSite=Lax");
    assertThat(cookie).doesNotContain("Domain");

    var gone = new MockHttpServletResponse();
    resolver.expireSession(request("/api/v1/s/acme/support/leave"), gone);
    assertThat(gone.getHeader("Set-Cookie")).startsWith("CB_SUPPORT=;").contains("Max-Age=0").contains("Path=/api/v1/s/acme");

    var usual = new MockHttpServletResponse();
    resolver.setSessionId(request("/api/v1/w/acme/auth/open"), usual, "other-id");
    assertThat(usual.getHeader("Set-Cookie")).startsWith("CB_SESSION=").doesNotContain("CB_SUPPORT").contains("Path=/");
  }
}
