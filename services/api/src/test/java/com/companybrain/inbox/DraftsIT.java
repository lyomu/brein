package com.companybrain.inbox;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.ai.AiMessage;
import com.companybrain.ai.AiProvider;
import com.companybrain.ai.AiRequest;
import com.companybrain.ai.AiResponse;
import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.UUID;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/** Drafts: the person's own unfinished things (ADR 0038), with a scripted stand-in model. */
@Import(DraftsIT.StandInModel.class)
@TestPropertySource(properties = {"cb.ai.routes.chat=stand-in:model-a", "cb.ai.routes.write=stand-in:model-a", "cb.ai.routes.default=stand-in:model-a"})
class DraftsIT extends IntegrationTest {
  static class Script implements AiProvider {
    final Queue<AiMessage> replies = new ArrayDeque<>();

    @Override
    public String id() {
      return "stand-in";
    }

    @Override
    public synchronized AiResponse complete(String model, AiRequest request) {
      var reply = replies.isEmpty() ? AiMessage.assistant("Draft title\n\nDraft text.") : replies.poll();
      boolean tool = reply.content().stream().anyMatch(b -> b instanceof AiMessage.ToolCall);
      return new AiResponse("stand-in", model, reply, tool ? "tool_use" : "end_turn", new AiResponse.Usage(30, 6));
    }

    @Override
    public AiResponse stream(String model, AiRequest request, Consumer<String> onText) {
      var r = complete(model, request);
      onText.accept(r.text());
      return r;
    }
  }

  @TestConfiguration
  static class StandInModel {
    @Bean
    Script script() {
      return new Script();
    }
  }

  @Autowired Script model;

  @BeforeEach
  void reset() {
    model.replies.clear();
  }

  private static String membershipOf(Browser who) {
    return who.get("/api/v1/auth/me").body().path("user").path("membershipId").asString();
  }

  private static List<JsonNode> drafts(Browser who) {
    var res = who.get("/api/v1/inbox?view=drafts");
    assertThat(res.status()).isEqualTo(200);
    var out = new ArrayList<JsonNode>();
    res.body().path("items").forEach(out::add);
    return out;
  }

  private static List<String> kinds(Browser who) {
    return drafts(who).stream().map(i -> i.path("kind").asString()).toList();
  }

  @Test
  void studioDraftsAiProposalsAndMailDraftsBelongToTheirOwner() throws Exception {
    var ws = signUp("drafts");
    Browser kofi = invite(ws, "kofi@" + ws.slug() + ".example.com", "member", null);
    Browser guest = invite(ws, "gus@" + ws.slug() + ".example.com", "guest", null);
    Browser zed = invite(ws, "zed@" + ws.slug() + ".example.com", "member", null);
    String amara = membershipOf(ws.owner());

    // a studio draft: private to the person who made it
    model.replies.add(AiMessage.assistant("Expense Claims Procedure\n\nPurpose: how to claim."));
    var made = ws.owner().post("/api/v1/studio/generate", Map.of("kind", "sop", "prompt", "How we claim expenses"));
    assertThat(made.status()).as(made.body().toString()).isEqualTo(200);
    String root = made.body().path("rootId").asString();
    var studio = drafts(ws.owner());
    assertThat(studio).hasSize(1);
    assertThat(studio.get(0).path("kind").asString()).isEqualTo("studio_draft");
    assertThat(studio.get(0).path("title").asString()).isEqualTo("Expense Claims Procedure");
    assertThat(studio.get(0).path("link").asString()).isEqualTo("/ai/studio?draft=" + root);

    // an AI proposal waiting for the person who ran the agent
    String p = ws.owner().post("/api/v1/work/projects", Map.of("key", "DRF", "name", "Drafts")).text("id");
    var agent = ws.owner().post("/api/v1/agents", Map.of("name", "Doer", "role", "Helper", "purpose", "Helps out.", "instructions", "Be brief.",
        "tools", List.of("create_task"), "actionLevel", 2, "shared", false));
    assertThat(agent.status()).as(agent.body().toString()).isEqualTo(201);
    model.replies.add(new AiMessage(AiMessage.Role.ASSISTANT, List.of(new AiMessage.ToolCall("c-1", "create_task", Map.of("projectId", p, "title", "Order oboe reeds")))));
    model.replies.add(AiMessage.assistant("Proposed."));
    ws.owner().post("/api/v1/agents/" + agent.text("id") + "/run", Map.of("input", "Add a task for reeds"));
    assertThat(kinds(ws.owner())).containsExactlyInAnyOrder("studio_draft", "agent_proposal");

    // a draft synced from the person's own mailbox, and a team draft in a shared inbox they are not a member of
    UUID box = UUID.randomUUID();
    UUID shared = UUID.randomUUID();
    try (var c = ownerConnection(); var s = c.createStatement()) {
      String tenant = "(select tenant_id from memberships where id = '" + amara + "')";
      for (var b : List.of(new String[] {box.toString(), "personal", "'" + amara + "'", "amara"}, new String[] {shared.toString(), "shared", "null", "help"})) {
        s.execute("insert into mailboxes (id, tenant_id, address, kind, owner_id, imap_host, imap_port, username, credentials, created_by) values ('"
            + b[0] + "', " + tenant + ", '" + b[3] + "@" + ws.slug() + ".example.com', '" + b[1] + "', " + b[2] + ", 'imap.test', 993, 'u', 'sealed', '" + amara + "')");
        s.execute("insert into mail_folders (id, tenant_id, mailbox_id, name, role) values (gen_random_uuid(), " + tenant + ", '" + b[0] + "', 'Drafts', 'drafts')");
        s.execute("insert into mail_threads (id, tenant_id, mailbox_id, subject) values (gen_random_uuid(), " + tenant + ", '" + b[0] + "', 'Quote for Zainab')");
        s.execute("insert into mail_messages (id, tenant_id, mailbox_id, thread_id, folder_id, subject) select gen_random_uuid(), " + tenant + ", '" + b[0]
            + "', t.id, f.id, 'Quote for Zainab' from mail_threads t, mail_folders f where t.mailbox_id = '" + b[0] + "' and f.mailbox_id = '" + b[0] + "'");
      }
      s.execute("insert into mailbox_members (tenant_id, mailbox_id, membership_id) values (" + tenant + ", '" + shared + "', '" + membershipOf(kofi) + "')");
    }
    var mail = drafts(ws.owner()).stream().filter(i -> i.path("kind").asString().equals("mail_draft")).toList();
    assertThat(mail).hasSize(1);
    assertThat(mail.get(0).path("link").asString()).isEqualTo("/mail?mailbox=" + box + "&folder=drafts");
    assertThat(ws.owner().get("/api/v1/inbox/counts").body().path("drafts").asInt()).isEqualTo(3); // the shared inbox's draft is not theirs: they are not a member
    assertThat(ws.owner().get("/api/v1/inbox/counts").body().path("inbox").asInt()).isZero(); // drafts are not in the Inbox

    // nobody else sees them: a colleague in the shared inbox, a guest, another workspace
    // a member of the shared inbox sees its draft as a team draft; non-members, guests and other workspaces do not
    var team = drafts(kofi);
    assertThat(team).hasSize(1);
    assertThat(team.get(0).path("kind").asString()).isEqualTo("mail_draft");
    assertThat(team.get(0).path("detail").asString()).startsWith("Team draft in help@");
    assertThat(team.get(0).path("link").asString()).isEqualTo("/mail?mailbox=" + shared + "&folder=drafts");
    assertThat(kofi.get("/api/v1/inbox/counts").body().path("drafts").asInt()).isEqualTo(1);
    assertThat(drafts(zed)).isEmpty();
    assertThat(kinds(guest)).isEmpty();
    assertThat(kinds(signUp("drafts-other").owner())).isEmpty();

    // discarding at the source clears the item
    assertThat(ws.owner().delete("/api/v1/studio/drafts/" + root).status()).isEqualTo(204);
    String proposal = drafts(ws.owner()).stream().filter(i -> i.path("kind").asString().equals("agent_proposal")).findFirst().orElseThrow().path("id").asString();
    assertThat(ws.owner().post("/api/v1/agents/approvals/" + proposal + "/decision", Map.of("approve", false)).status()).isEqualTo(200);
    assertThat(kinds(ws.owner())).containsExactly("mail_draft");
  }
}
