package com.companybrain.orchestrator;

import com.companybrain.context.ContextEngine;
import com.companybrain.memory.Memory;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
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
    return tool(AiTool.Kind.READ, name, description, schema, run);
  }

  private static AiTool tool(AiTool.Kind kind, String name, String description, Map<String, Object> schema, java.util.function.Function<Map<String, Object>, String> run) {
    return new AiTool() {
      @Override public String name() { return name; }
      @Override public String description() { return description; }
      @Override public Kind kind() { return kind; }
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

  @Bean
  AiTool findProjects(com.companybrain.work.WorkForAi work) {
    return tool("find_projects", "Find projects the signed-in person can open, by words in the name or key. Returns each project's id, key and name.",
        schema(Map.of("words", string("Words from the project's name or key. Empty lists the first ten."))), in -> {
          var found = work.findProjects(in.get("words") == null ? "" : String.valueOf(in.get("words")));
          if (found.isEmpty()) return "No project you can open matches.";
          return found.stream().map(p -> p.name() + " (" + p.key() + ") id " + p.id()).collect(Collectors.joining("\n"));
        });
  }

  @Bean
  AiTool findTasks(Tasks tasks) {
    return tool("find_tasks", "Find tasks the signed-in person can open, by words in the title or key. Returns each task's id, key and title.",
        schema(Map.of("words", string("Words from the task's title or key.")), "words"), in -> {
          var found = tasks.relevant(com.companybrain.context.ContextEngine.words(String.valueOf(in.get("words"))), 10);
          if (found.isEmpty()) return "No task you can open matches.";
          return found.stream().map(t -> t.key() + " " + t.title() + " in " + t.projectName() + " id " + t.id()).collect(Collectors.joining("\n"));
        });
  }

  private static UUID id(Map<String, Object> in, String key) {
    try {
      return UUID.fromString(String.valueOf(in.get(key)));
    } catch (IllegalArgumentException e) {
      throw com.companybrain.shared.ApiException.badRequest("bad_id", "That is not a valid " + key + ".");
    }
  }

  @Nullable
  private static String text(Map<String, Object> in, String key) {
    Object v = in.get(key);
    return v == null || String.valueOf(v).isBlank() ? null : String.valueOf(v);
  }

  /**
   * A change tool. Never runs from a model's call: it becomes a step of a proposal, and runs only after
   * approval, as the person who asked (ADR 0054). The project's owners approve too when that's someone else.
   */
  @Bean
  AiTool createTask(Tasks tasks, com.companybrain.work.WorkForAi work) {
    var schema = schema(Map.of("projectId", string("The project id."), "title", string("The task title."), "description", string("What needs doing, optional.")),
        "projectId", "title");
    return new AiTool() {
      @Override public String name() { return "create_task"; }
      @Override public String description() { return "Propose a new task in a project. A person must approve it before it exists."; }
      @Override public Kind kind() { return Kind.CHANGE; }
      @Override public Map<String, Object> inputSchema() { return schema; }
      @Override public String run(Map<String, Object> in) { return change(in).message(); }
      @Override public String title() { return "Create a task"; }
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return work.projectOwners(id(in, "projectId")); }
      @Override public String scopeOf(Map<String, Object> in) { return "project:" + id(in, "projectId"); }

      @Override public Target target(Map<String, Object> in) {
        UUID project = id(in, "projectId");
        String label = work.projectLabel(project).orElseThrow(() -> com.companybrain.shared.ApiException.notFound("That project doesn't exist."));
        return new Target("project:" + project, "project " + label, work.projectOwners(project), Map.of("projectId", label));
      }

      @Override public void check(Map<String, Object> in) {
        work.requireCanCreateTask(id(in, "projectId"));
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return work.canOpen(id(in, "projectId"), membershipId);
      }

      @Override public Result change(Map<String, Object> in) {
        var t = tasks.create(id(in, "projectId"), String.valueOf(in.get("title")), null, text(in, "description"), null, null, null, null, null, null);
        return new Result("Created " + t.key() + " " + t.title(), "/work/tasks/" + t.key(), Map.of("kind", "task", "id", t.id().toString()));
      }
    };
  }

  @Bean
  AiTool commentOnTask(Tasks tasks, com.companybrain.work.WorkForAi work) {
    var schema = schema(Map.of("taskId", string("The task id."), "body", string("The comment.")), "taskId", "body");
    return new AiTool() {
      @Override public String name() { return "comment_on_task"; }
      @Override public String description() { return "Propose a comment on a task. A person must approve it before it is posted."; }
      @Override public Kind kind() { return Kind.CHANGE; }
      @Override public Map<String, Object> inputSchema() { return schema; }
      @Override public String run(Map<String, Object> in) { return change(in).message(); }
      @Override public String title() { return "Comment on a task"; }
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return work.projectOwners(work.projectOf(id(in, "taskId"))); }
      @Override public String scopeOf(Map<String, Object> in) { return "project:" + work.projectOf(id(in, "taskId")); }

      @Override public Target target(Map<String, Object> in) {
        UUID task = id(in, "taskId");
        String label = work.taskLabel(task).orElseThrow(() -> com.companybrain.shared.ApiException.notFound("That task doesn't exist."));
        UUID project = work.projectOf(task);
        return new Target("project:" + project, "project " + work.projectLabel(project).orElse(""), work.projectOwners(project), Map.of("taskId", label));
      }

      @Override public void check(Map<String, Object> in) {
        work.requireCanComment(id(in, "taskId"));
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return work.canOpen(work.projectOf(id(in, "taskId")), membershipId);
      }

      @Override public Result change(Map<String, Object> in) {
        UUID task = id(in, "taskId");
        var c = tasks.comment(task, String.valueOf(in.get("body")));
        var key = tasks.find(task).map(Tasks.WorkTask::key).orElse("");
        return new Result("Comment posted", key.isEmpty() ? null : "/work/tasks/" + key, Map.of("kind", "comment", "id", c.id().toString()));
      }
    };
  }

  private static String clip(String text, int max) {
    return text == null ? "" : text.length() <= max ? text : text.substring(0, max);
  }
}
