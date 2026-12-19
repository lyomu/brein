package com.companybrain.orchestrator;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Component;

/** Every tool and skill the product knows. Names are unique and a skill can name only tools that exist; checked at start-up. */
@Component
public class Registry {
  private final Map<String, AiTool> tools = new LinkedHashMap<>();
  private final Map<String, Skill> skills = new LinkedHashMap<>();

  Registry(List<AiTool> toolBeans, List<Skill> skillBeans) {
    for (var t : toolBeans) {
      if (tools.putIfAbsent(t.name(), t) != null) throw new IllegalStateException("Two tools are named " + t.name());
    }
    for (var s : skillBeans) {
      if (skills.putIfAbsent(s.name(), s) != null) throw new IllegalStateException("Two skills are named " + s.name());
      for (String tool : s.tools()) {
        if (!tools.containsKey(tool)) throw new IllegalStateException("Skill " + s.name() + " uses an unknown tool: " + tool);
        if (tools.get(tool).kind() == AiTool.Kind.CHANGE) throw new IllegalStateException("Skill " + s.name() + " may not use a tool that changes data: " + tool);
      }
    }
  }

  public Optional<AiTool> tool(String name) {
    return Optional.ofNullable(tools.get(name));
  }

  public Optional<Skill> skill(String name) {
    return Optional.ofNullable(skills.get(name));
  }

  public List<AiTool> tools() {
    return new ArrayList<>(tools.values());
  }

  public List<Skill> skills() {
    return new ArrayList<>(skills.values());
  }
}
