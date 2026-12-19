package com.companybrain.mail;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class MailRouteOrderTest {
  private static MailRoutes.Route route(String name) {
    return new MailRoutes.Route() {
      @Override public String name() { return name; }
      @Override public boolean configured() { return true; }
      @Override public String send(MailRoutes.Outgoing m) { return "id"; }
    };
  }

  @Test
  void providersAreTriedInTheOrderTheSettingNamesThem() {
    var ses = route("ses");
    var postmark = route("postmark");
    assertThat(MailOutbox.ordered(List.of(ses, postmark), "postmark,ses")).containsExactly(postmark, ses);
    assertThat(MailOutbox.ordered(List.of(postmark, ses), "ses,postmark")).containsExactly(ses, postmark);
    assertThat(MailOutbox.ordered(List.of(ses, postmark), "postmark")).containsExactly(postmark, ses);
  }
}
