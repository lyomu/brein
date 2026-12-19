package com.companybrain.orchestrator;

import com.companybrain.context.ContextEngine;
import com.companybrain.memory.Memory;
import com.companybrain.shared.CurrentUser;
import com.companybrain.work.Tasks;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** The first tools. All read-only, all running as the signed-in person through the same checks as the screens. */
@Configuration
class BuiltinTools {
  private static Map<String, Object> schema(Map<String, Object> props, String... required) {
    return Map.of("type", "object", "properties", props, "required", List.of(required));
  }

  private static Map<String, Object> string(String description) {
    return Map.of("type", "string", "description", description);
  }

  private static AiTool tool(String name, String description, Map<String, Object> schema, java.util.function.Function<Map<String, Object>, String> run) {
    return new AiTool() {
      @Override public String name() { return name; }
      @Override public String description() { return description; }
      @Override public Kind kind() { return Kind.READ; }
      @Override public Map<String, Object> inputSchema() { return schema; }
      @Override public String run(Map<String, Object> input) { return run.apply(input); }
    };
  }

  @Bean
  AiTool searchCompany(ContextEngine context) {
    return tool("search_company", "Find what the signed-in person may read about a question: wiki pages, people, memory, projects, tasks and meeting transcripts.",
        schema(Map.of("question", string("What to look for, in plain words.")), "question"), in -> {
          var me = CurrentUser.require();
          var items = context.gather(com.companybrain.access.Principal.membership(me.membershipId()), String.valueOf(in.get("question")));
          if (items.isEmpty()) return "Nothing found that you may read.";
          return items.stream().map(i -> "[" + i.type() + "] " + i.title() + (i.relation() == null ? "" : " (" + i.relation() + ")") + "\n" + clip(i.text(), 1_500))
              .collect(Collectors.joining("\n---\n"));
        });
  }

  @Bean
  AiTool myTasks(Tasks tasks) {
    return tool("my_tasks", "List the signed-in person's open tasks, with project, status and due date.", schema(Map.of()), in -> {
      var list = tasks.mine(false);
      if (list.isEmpty()) return "No open tasks.";
      return list.stream().limit(40).map(t -> t.key() + " " + t.title() + " [" + t.statusName() + (t.dueDate() == null ? "" : ", due " + t.dueDate()) + "] in " + t.projectName())
          .collect(Collectors.joining("\n"));
    });
  }

  @Bean
  AiTool getTask(Tasks tasks) {
    return tool("get_task", "Read one task by its id, if the signed-in person may open it.", schema(Map.of("id", string("The task id.")), "id"), in -> {
      UUID id;
      try {
        id = UUID.fromString(String.valueOf(in.get("id")));
      } catch (IllegalArgumentException e) {
        return "That is not a task id.";
      }
      return tasks.find(id).map(t -> t.key() + " " + t.title() + "\nStatus: " + t.statusName() + "\nProject: " + t.projectName() + "\n" + clip(t.description(), 2_000))
          .orElse("No such task, or you may not open it.");
    });
  }

  @Bean
  AiTool recallMemory(Memory memory) {
    return tool("recall_memory", "Look up company memory entries that the signed-in person may read.", schema(Map.of("question", string("What to recall.")), "question"), in -> {
      var found = memory.recallAny(ContextEngine.words(String.valueOf(in.get("question"))), 5);
      if (found.isEmpty()) return "Nothing remembered about that.";
      return found.stream().map(m -> m.title() + " (" + m.kind() + ")\n" + clip(m.body(), 1_500)).collect(Collectors.joining("\n---\n"));
    });
  }

  private static String clip(String text, int max) {
    return text == null ? "" : text.length() <= max ? text : text.substring(0, max);
  }
}
