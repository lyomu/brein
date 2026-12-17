package com.companybrain.search;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.Browser;
import com.companybrain.support.IntegrationTest;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;

/** Meaning-based search with a stand-in model that knows a few synonyms. */
@Import(SemanticSearchIT.StandInModel.class)
class SemanticSearchIT extends IntegrationTest {
  @TestConfiguration
  static class StandInModel {
    private static final Set<String> BUILDING = Set.of("engineer", "developer", "programmer", "software", "backend");
    private static final Set<String> MONEY = Set.of("finance", "payroll", "salary", "accounts", "money");

    @Bean
    TextEmbedder standInEmbedder() {
      return new TextEmbedder() {
        public String model() {
          return "stand-in-1";
        }

        public List<float[]> embed(List<String> texts) {
          return texts.stream().map(text -> {
            float[] v = {0, 0, 0.1f};
            for (String w : text.toLowerCase().split("[^a-z]+")) {
              if (BUILDING.contains(w)) v[0] += 1;
              if (MONEY.contains(w)) v[1] += 1;
            }
            return v;
          }).toList();
        }
      };
    }
  }

  @Autowired SearchEmbeddings embeddings;

  @Test
  void findsPeopleByMeaningNotJustTheirWords() {
    var ws = signUp("semantic");
    String email = "kofi@" + ws.slug() + ".example.com";
    invite(ws, email, "member", null);
    String kofi = null;
    for (var m : ws.owner().get("/api/v1/members").body()) {
      if (m.path("email").asString().equals(email)) kofi = m.path("membershipId").asString();
    }
    ws.owner().put("/api/v1/members/" + kofi + "/profile", Map.of("jobTitle", "Backend Engineer"));
    Browser guest = invite(ws, "guest@" + ws.slug() + ".example.com", "guest", null);

    embeddings.embedDue();

    var found = ws.owner().get("/api/v1/search?q=developer").body();
    assertThat(found.path("semantic").asBoolean()).isTrue();
    assertThat(found.path("results").size()).isEqualTo(1);
    assertThat(found.path("results").get(0).path("id").asString()).isEqualTo(kofi);
    // Unrelated meaning finds nothing, and the permission filter still applies to vector matches.
    assertThat(ws.owner().get("/api/v1/search?q=payroll").body().path("results").size()).isZero();
    assertThat(guest.get("/api/v1/search?q=developer").body().path("results").size()).isZero();

    // A changed profile gets a fresh vector on the next round; nothing else is re-embedded.
    ws.owner().put("/api/v1/members/" + kofi + "/profile", Map.of("jobTitle", "Payroll lead"));
    assertThat(ws.owner().get("/api/v1/search?q=developer").body().path("results").size()).isZero();
    embeddings.embedDue();
    assertThat(ws.owner().get("/api/v1/search?q=salary").body().path("results").get(0).path("id").asString())
        .isEqualTo(kofi);
  }
}
