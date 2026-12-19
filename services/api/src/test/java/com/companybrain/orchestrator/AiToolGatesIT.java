package com.companybrain.orchestrator;

import static org.assertj.core.api.Assertions.assertThat;

import com.companybrain.support.IntegrationTest;
import java.util.ArrayList;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Release gate "AI tool permission enforcement" (blueprint 15.2), applied to every tool that is
 * actually registered, so a new tool cannot slip in without the same guarantees.
 */
class AiToolGatesIT extends IntegrationTest {
  @Autowired
  Registry registry;

  @Test
  void noToolAnswersWhenNobodyIsSignedIn() {
    var leaked = new ArrayList<String>();
    for (var tool : registry.tools()) {
      try {
        String out = tool.run(Map.of("query", "salary", "id", java.util.UUID.randomUUID().toString()));
        leaked.add(tool.name() + " answered with: " + out);
      } catch (RuntimeException expected) {
        // refused: no signed-in person, no data
      }
    }
    assertThat(leaked).as("tools that returned something without a signed-in person").isEmpty();
  }

  @Test
  void everyToolDescribesItsInputsAndTheCatalogueIsClean() {
    for (var tool : registry.tools()) {
      assertThat(tool.description()).as(tool.name()).isNotBlank();
      assertThat(tool.inputSchema()).as(tool.name()).containsEntry("type", "object");
      assertThat(tool.kind()).isNotNull();
    }
    // A tool that changes data is never part of a skill, so a model cannot be handed it by default.
    for (var skill : registry.skills()) {
      for (String name : skill.tools()) {
        assertThat(registry.tool(name).orElseThrow().kind()).as(skill.name() + " uses " + name)
            .isNotEqualTo(AiTool.Kind.CHANGE);
      }
    }
  }
}
