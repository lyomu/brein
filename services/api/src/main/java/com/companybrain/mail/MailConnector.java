package com.companybrain.mail;

import com.companybrain.shared.Nullable;
import jakarta.mail.Session;
import java.util.Properties;
import org.springframework.stereotype.Component;

/** Opens a connection to a mail host to see whether the settings work. Tests replace it with a stand-in. */
public interface MailConnector {
  record Settings(String imapHost, int imapPort, String imapTls, @Nullable String smtpHost, @Nullable Integer smtpPort, String smtpTls,
      String username, String password) {}

  /** Null when everything connected; otherwise a short reason a person can act on. */
  @Nullable String test(Settings s);

  @Component
  class Jakarta implements MailConnector {
    @Override
    public @Nullable String test(Settings s) {
      var imap = props("imap", s.imapTls());
      try {
        var store = Session.getInstance(imap).getStore("tls".equals(s.imapTls()) ? "imaps" : "imap");
        store.connect(s.imapHost(), s.imapPort(), s.username(), s.password());
        store.close();
      } catch (jakarta.mail.AuthenticationFailedException e) {
        return "The mail host refused the username or password.";
      } catch (Exception e) {
        return "Could not reach the incoming (IMAP) server: " + brief(e);
      }
      if (s.smtpHost() != null && !s.smtpHost().isBlank()) {
        try {
          var smtp = props("smtp", s.smtpTls());
          var transport = Session.getInstance(smtp).getTransport("tls".equals(s.smtpTls()) ? "smtps" : "smtp");
          transport.connect(s.smtpHost(), s.smtpPort() == null ? 587 : s.smtpPort(), s.username(), s.password());
          transport.close();
        } catch (jakarta.mail.AuthenticationFailedException e) {
          return "The outgoing (SMTP) server refused the username or password.";
        } catch (Exception e) {
          return "Could not reach the outgoing (SMTP) server: " + brief(e);
        }
      }
      return null;
    }

    static Properties props(String proto, String tls) {
      var p = new Properties();
      String prefix = "mail." + ("tls".equals(tls) ? proto + "s" : proto) + ".";
      p.put(prefix + "connectiontimeout", "8000");
      p.put(prefix + "timeout", "10000");
      p.put(prefix + "auth", "true");
      // reading a message to sync it must never mark it read on the mail host
      p.put(prefix + "peek", "true");
      if ("starttls".equals(tls)) {
        p.put(prefix + "starttls.enable", "true");
        p.put(prefix + "starttls.required", "true");
      }
      return p;
    }

    private static String brief(Exception e) {
      String m = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
      return m.length() > 160 ? m.substring(0, 160) : m;
    }
  }
}
