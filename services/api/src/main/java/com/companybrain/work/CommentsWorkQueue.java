package com.companybrain.work;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Open task comments given to the person (B1-4), in the Inbox beside their tasks. Each stays until
 * it's resolved, and only while the person can open its project.
 */
@Component
class CommentsWorkQueue implements WorkQueueSource {
  private final CommentAssignments assignments;
  private final TaskFollowers followers;

  CommentsWorkQueue(CommentAssignments assignments, TaskFollowers followers) {
    this.assignments = assignments;
    this.followers = followers;
  }

  @Override
  @Transactional(readOnly = true)
  public List<WorkItem> items(int limit) {
    return assignments.mine(limit).stream()
        .map(c -> new WorkItem(WorkItem.TASK, "task_comment", c.id(), "Comment on " + c.taskKey() + " " + c.taskTitle(),
            c.authorName() + ": " + followers.snippet(c.body()), Tasks.link(c.taskKey()), c.assignedAt(), null))
        .toList();
  }

  @Override
  @Transactional(readOnly = true)
  public Map<String, Integer> counts() {
    return Map.of(WorkItem.TASK, assignments.countMine());
  }

}
