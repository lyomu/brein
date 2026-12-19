package com.companybrain.orchestrator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RegistryTest {
  private static AiTool tool(String name, AiTool.Kind kind) {
    return new AiTool() {
      @Override public String name() { return name; }
      @Override public String description() { return "x"; }
      @Override public Kind kind() { return kind; }
      @Override public Map<String, Object> inputSchema() { return Map.of("type", "object"); }
      @Override public String run(Map<String, Object> input) { return "ok"; }
    };
  }

  private static Skill skill(String name, String... tools) {
    return new Skill(name, "d", "chat", "f", "s", List.of(tools), 3, Validator.nonEmpty());
  }

  @Test
  void namesAreUniqueAndSkillsUseOnlyKnownReadOnlyTools() {
    assertThatThrownBy(() -> new Registry(List.of(tool("a", AiTool.Kind.READ), tool("a", AiTool.Kind.READ)), List.of())).hasMessageContaining("Two tools");
    assertThatThrownBy(() -> new Registry(List.of(tool("a", AiTool.Kind.READ)), List.of(skill("s", "missing")))).hasMessageContaining("unknown tool");
    assertThatThrownBy(() -> new Registry(List.of(tool("w", AiTool.Kind.CHANGE)), List.of(skill("s", "w")))).hasMessageContaining("changes data");
    var ok = new Registry(List.of(tool("a", AiTool.Kind.READ), tool("d", AiTool.Kind.DRAFT)), List.of(skill("s", "a", "d")));
    assertThat(ok.skill("s")).isPresent();
    assertThat(ok.tool("nope")).isEmpty();
  }

  @Test
  void validatorsCheckTheFinalAnswer() {
    var json = Validator.jsonObject("summary", "focus");
    assertThat(json.check("{\"summary\":\"x\",\"focus\":[]}")).isEmpty();
    assertThat(json.check("```json\n{\"summary\":\"x\",\"focus\":[]}\n```")).isEmpty();
    assertThat(json.check("not json")).hasValueSatisfying(p -> assertThat(p).contains("valid JSON"));
    assertThat(json.check("{\"summary\":\"x\"}")).hasValueSatisfying(p -> assertThat(p).contains("focus"));
    assertThat(Validator.nonEmpty().check("  ")).isPresent();
    assertThat(Validator.maxChars(3).check("abcd")).isPresent();
  }
}
