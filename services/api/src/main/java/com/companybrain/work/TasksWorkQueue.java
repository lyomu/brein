package com.companybrain.work;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Open tasks assigned to the person, for the Inbox (ADR 0038). Backlog tasks wait in My tasks only. */
@Component
class TasksWorkQueue implements WorkQueueSource {
  private final Tasks tasks;

  TasksWorkQueue(Tasks tasks) {
    this.tasks = tasks;
  }

  private List<Tasks.WorkTask> open() {
    return tasks.mine(false).stream().filter(t -> !"backlog".equals(t.statusKind())).toList();
  }

  @Override
  public List<WorkItem> items(int limit) {
    return open().stream().limit(limit)
        .map(t -> new WorkItem(WorkItem.TASK, "task", t.id(), t.key() + " " + t.title(), t.projectName() + " · " + t.statusName(),
            "/work/projects/" + t.projectId() + "?task=" + t.id(), t.updatedAt(), t.dueDate()))
        .toList();
  }

  @Override
  public Map<String, Integer> counts() {
    return Map.of(WorkItem.TASK, open().size());
  }
}
