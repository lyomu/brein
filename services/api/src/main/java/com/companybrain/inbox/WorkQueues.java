package com.companybrain.inbox;

import static com.companybrain.inbox.WorkItem.APPROVAL;
import static com.companybrain.inbox.WorkItem.DRAFT;
import static com.companybrain.inbox.WorkItem.MENTION;
import static com.companybrain.inbox.WorkItem.REVIEW;
import static com.companybrain.inbox.WorkItem.TASK;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Gathers the person's work queues from every {@link WorkQueueSource} (ADR 0038). Reviews is a
 * filtered view of the Inbox, not a separate store; Drafts is its own view.
 */
@Service
public class WorkQueues {
  static final int PER_SOURCE = 50;
  static final int MAX_ITEMS = 100;

  /** Which categories each view shows. */
  static final Map<String, Set<String>> VIEWS = Map.of(
      "inbox", Set.of(TASK, APPROVAL, REVIEW, MENTION),
      "reviews", Set.of(APPROVAL, REVIEW),
      "drafts", Set.of(DRAFT));

  public record WorkQueueCounts(int inbox, int reviews, int drafts) {}

  public record WorkQueueView(@Schema(allowableValues = {"inbox", "reviews", "drafts"}) String view, List<WorkItem> items, WorkQueueCounts counts) {}

  private final List<WorkQueueSource> sources;

  WorkQueues(List<WorkQueueSource> sources) {
    this.sources = sources;
  }

  public WorkQueueView view(String view) {
    var categories = VIEWS.get(view);
    if (categories == null) throw ApiException.badRequest("invalid_view", "Choose inbox, reviews or drafts.");
    CurrentUser.require();
    var items = sources.stream()
        .flatMap(s -> s.items(PER_SOURCE).stream())
        .filter(i -> categories.contains(i.category()))
        .sorted(Comparator.comparing(WorkItem::at).reversed())
        .limit(MAX_ITEMS)
        .toList();
    return new WorkQueueView(view, items, counts());
  }

  public WorkQueueCounts counts() {
    CurrentUser.require();
    var byCategory = new HashMap<String, Integer>();
    for (var source : sources) source.counts().forEach((k, v) -> byCategory.merge(k, v, Integer::sum));
    return new WorkQueueCounts(sum(byCategory, "inbox"), sum(byCategory, "reviews"), sum(byCategory, "drafts"));
  }

  private static int sum(Map<String, Integer> byCategory, String view) {
    return VIEWS.get(view).stream().mapToInt(c -> byCategory.getOrDefault(c, 0)).sum();
  }
}
