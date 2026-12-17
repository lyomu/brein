package com.companybrain.notifications;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

import com.companybrain.shared.Mailer;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

class NotificationsIT extends IntegrationTest {
  @MockitoSpyBean Mailer mailer;

  private String membershipOf(Workspace ws, String email) {
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) return m.path("membershipId").asString();
    }
    throw new AssertionError("no member " + email);
  }

  @Test
  void aRoleChangeNotifiesThePersonInTheAppAndByEmail() {
    var ws = signUp("notifyrole");
    String email = "kofi@" + ws.slug() + ".example.com";
    Browser kofi = invite(ws, email, "member", null);
    String id = membershipOf(ws, email);
    clearInvocations(mailer);

    assertThat(ws.owner().put("/api/v1/members/" + id + "/role", Map.of("role", "manager")).status()).isEqualTo(204);
    var inbox = kofi.get("/api/v1/notifications").body();
    assertThat(inbox.path("unread").asInt()).isEqualTo(1);
    var first = inbox.path("items").get(0);
    assertThat(first.path("type").asString()).isEqualTo("role.changed");
    assertThat(first.path("title").asString()).isEqualTo("You're now a Manager");
    assertThat(first.path("actorName").asString()).isEqualTo("Amara Okafor");
    verify(mailer, timeout(2000)).send(eq(email), contains("You're now a Manager"), contains("/account/preferences"));
    // The person who made the change isn't notified about their own action.
    for (var n : ws.owner().get("/api/v1/notifications").body().path("items")) {
      assertThat(n.path("type").asString()).isNotEqualTo("role.changed");
    }
  }

  @Test
  void readingIsPerPersonAndOthersCannotTouchYourNotifications() {
    var ws = signUp("notifyread");
    String email = "zainab@" + ws.slug() + ".example.com";
    Browser zainab = invite(ws, email, "member", null);
    String id = membershipOf(ws, email);
    ws.owner().put("/api/v1/members/" + id + "/role", Map.of("role", "manager"));
    ws.owner().put("/api/v1/members/" + id + "/role", Map.of("role", "member"));
    var items = zainab.get("/api/v1/notifications").body().path("items");
    assertThat(items.size()).isEqualTo(2);
    String notificationId = items.get(0).path("id").asString();

    assertThat(ws.owner().post("/api/v1/notifications/" + notificationId + "/read", Map.of()).status()).isEqualTo(404);
    assertThat(zainab.post("/api/v1/notifications/" + notificationId + "/read", Map.of()).status()).isEqualTo(204);
    assertThat(zainab.get("/api/v1/notifications").body().path("unread").asInt()).isEqualTo(1);
    assertThat(zainab.post("/api/v1/notifications/read-all", Map.of()).status()).isEqualTo(204);
    assertThat(zainab.get("/api/v1/notifications").body().path("unread").asInt()).isZero();

    var other = signUp("notifyother");
    assertThat(other.owner().post("/api/v1/notifications/" + notificationId + "/read", Map.of()).status()).isEqualTo(404);
  }

  @Test
  void preferencesTurnDeliveryOffPerType() {
    var ws = signUp("notifyprefs");
    String email = "priya@" + ws.slug() + ".example.com";
    Browser priya = invite(ws, email, "member", null);
    String id = membershipOf(ws, email);

    var prefs = priya.get("/api/v1/notification-preferences").body();
    assertThat(prefs.size()).isEqualTo(NotificationType.values().length);
    assertThat(priya.put("/api/v1/notification-preferences/role.changed", Map.of("inApp", false, "email", false)).status())
        .isEqualTo(200);
    assertThat(priya.put("/api/v1/notification-preferences/nonsense", Map.of("inApp", true, "email", true)).status())
        .isEqualTo(404);
    clearInvocations(mailer);
    ws.owner().put("/api/v1/members/" + id + "/role", Map.of("role", "admin"));
    assertThat(priya.get("/api/v1/notifications").body().path("items").size()).isZero();
    verify(mailer, never()).send(eq(email), anyString(), anyString());
  }

  @Test
  void adminsHearWhenSomeoneJoinsAndPeopleHearAboutNewManagers() {
    var ws = signUp("notifyjoin");
    String email = "tomas@" + ws.slug() + ".example.com";
    Browser tomas = invite(ws, email, "member", null);
    var ownerInbox = ws.owner().get("/api/v1/notifications").body().path("items");
    assertThat(ownerInbox.get(0).path("type").asString()).isEqualTo("member.joined");
    assertThat(ownerInbox.get(0).path("link").asString()).isEqualTo("/admin/members");

    String tomasId = membershipOf(ws, email);
    String ownerId = membershipOf(ws, ws.email());
    var body = new java.util.HashMap<String, Object>();
    body.put("jobTitle", null);
    body.put("departmentId", null);
    body.put("managerId", ownerId);
    body.put("locationId", null);
    assertThat(ws.owner().put("/api/v1/members/" + tomasId + "/profile", body).status()).isEqualTo(200);
    assertThat(tomas.get("/api/v1/notifications").body().path("items").get(0).path("title").asString())
        .isEqualTo("You now report to Amara Okafor");
  }

  @Test
  void theLiveNudgeCarriesNoContent() throws Exception {
    var ws = signUp("notifynudge");
    String email = "hana@" + ws.slug() + ".example.com";
    invite(ws, email, "member", null);
    ws.owner().put("/api/v1/members/" + membershipOf(ws, email) + "/role", Map.of("role", "manager"));
    try (var c = ownerConnection(); var s = c.createStatement();
        var rs = s.executeQuery("select payload::text from outbox_events where type = 'notification.created' order by created_at desc limit 1")) {
      assertThat(rs.next()).isTrue();
      assertThat(rs.getString(1)).contains("recipientId").doesNotContain("Manager");
    }
  }
}
