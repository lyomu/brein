package com.companybrain.identity;

import com.companybrain.tenancy.WorkspacePath;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.session.web.http.CookieHttpSessionIdResolver;
import org.springframework.session.web.http.DefaultCookieSerializer;
import org.springframework.session.web.http.HttpSessionIdResolver;

/**
 * Which cookie holds the session (ADR 0052 point 9). Everyone's session is the usual cookie, for the whole site. A
 * Company Brain support session gets its own cookie, sent only to its company's support path
 * (/api/v1/s/&lt;company&gt;), so it never mixes with anyone's own sign-in in the same browser, and a browser never
 * sends it to another company or to the member pages. On a support path only that cookie is read.
 */
@Configuration(proxyBeanMethods = false)
class SessionCookies {
  static final String SUPPORT_COOKIE = "CB_SUPPORT";

  @Bean
  HttpSessionIdResolver httpSessionIdResolver(
      @Value("${server.servlet.session.cookie.name:CB_SESSION}") String name,
      @Value("${server.servlet.session.cookie.secure:false}") boolean secure) {
    // The usual cookie, as application.yml describes it (defining this resolver turns off Boot's own cookie set-up).
    var serializer = new DefaultCookieSerializer();
    serializer.setCookieName(name);
    serializer.setUseHttpOnlyCookie(true);
    serializer.setSameSite("Lax");
    serializer.setUseSecureCookie(secure);
    var usual = new CookieHttpSessionIdResolver();
    usual.setCookieSerializer(serializer);
    return new Resolver(usual, secure);
  }

  static final class Resolver implements HttpSessionIdResolver {
    private final HttpSessionIdResolver usual;
    private final boolean secure;

    Resolver(HttpSessionIdResolver usual, boolean secure) {
      this.usual = usual;
      this.secure = secure;
    }

    @Override
    public List<String> resolveSessionIds(HttpServletRequest request) {
      if (WorkspacePath.supportCompany(request.getRequestURI()) == null) return usual.resolveSessionIds(request);
      var ids = new ArrayList<String>();
      var cookies = request.getCookies();
      if (cookies != null) for (Cookie c : cookies) if (SUPPORT_COOKIE.equals(c.getName()) && !c.getValue().isBlank()) ids.add(c.getValue());
      return ids;
    }

    @Override
    public void setSessionId(HttpServletRequest request, HttpServletResponse response, String sessionId) {
      String company = WorkspacePath.supportCompany(request.getRequestURI());
      if (company == null) {
        usual.setSessionId(request, response, sessionId);
        return;
      }
      response.addHeader(HttpHeaders.SET_COOKIE, cookie(company, sessionId, null).toString());
    }

    @Override
    public void expireSession(HttpServletRequest request, HttpServletResponse response) {
      String company = WorkspacePath.supportCompany(request.getRequestURI());
      if (company == null) {
        usual.expireSession(request, response);
        return;
      }
      response.addHeader(HttpHeaders.SET_COOKIE, cookie(company, "", Duration.ZERO).toString());
    }

    ResponseCookie cookie(String company, String value, @com.companybrain.shared.Nullable Duration maxAge) {
      var b = ResponseCookie.from(SUPPORT_COOKIE, value).path(WorkspacePath.SUPPORT_PREFIX + company).httpOnly(true).secure(secure).sameSite("Lax");
      return (maxAge == null ? b : b.maxAge(maxAge)).build();
    }
  }
}
