package com.companybrain.inbox;

import static com.companybrain.inbox.WorkItem.APPROVAL;
import static com.companybrain.inbox.WorkItem.DRAFT;
import static com.companybrain.inbox.WorkItem.MENTION;
import static com.companybrain.inbox.WorkItem.REVIEW;
import static com.companybrain.inbox.WorkItem.TASK;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Gathers the person's work queues from every {@link WorkQueueSource} (ADR 0038). Reviews is a
 * filtered view of the Inbox, not a separate store; Drafts is its own view. A source that fails is
 * logged and left out, so one broken module cannot blank the whole list; the view says it is incomplete.
 */
@Service
public class WorkQueues {
  private static final Logger log = LoggerFactory.getLogger(WorkQueues.class);
  static final int PER_SOURCE = 50;
  static final int MAX_ITEMS = 100;

  /** Which categories each view shows. */
  static final Map<String, Set<String>> VIEWS = Map.of(
      "inbox", Set.of(TASK, APPROVAL, REVIEW, MENTION),
      "reviews", Set.of(APPROVAL, REVIEW),
      "drafts", Set.of(DRAFT));

  public record WorkQueueCounts(int inbox, int reviews, int drafts) {}

  /** {@code incomplete} is true when a source could not be read, so items or counts may be missing. */
  public record WorkQueueView(@Schema(allowableValues = {"inbox", "reviews", "drafts"}) String view, List<WorkItem> items, WorkQueueCounts counts,
      boolean incomplete) {}

  private record Tally(WorkQueueCounts counts, boolean incomplete) {}

  private final List<WorkQueueSource> sources;

  WorkQueues(List<WorkQueueSource> sources) {
    this.sources = sources;
  }

  public WorkQueueView view(String view) {
    var categories = VIEWS.get(view);
    if (categories == null) throw ApiException.badRequest("invalid_view", "Choose inbox, reviews or drafts.");
    CurrentUser.require();
    var found = new ArrayList<WorkItem>();
    boolean incomplete = false;
    for (var source : sources) {
      try {
        found.addAll(source.items(PER_SOURCE));
      } catch (RuntimeException e) {
        skipped(source, e);
        incomplete = true;
      }
    }
    var items = found.stream()
        .filter(i -> categories.contains(i.category()))
        .sorted(Comparator.comparing(WorkItem::at).reversed())
        .limit(MAX_ITEMS)
        .toList();
    var tally = tally();
    return new WorkQueueView(view, items, tally.counts(), incomplete || tally.incomplete());
  }

  public WorkQueueCounts counts() {
    CurrentUser.require();
    return tally().counts();
  }

  private Tally tally() {
    var byCategory = new HashMap<String, Integer>();
    boolean incomplete = false;
    for (var source : sources) {
      try {
        source.counts().forEach((k, v) -> byCategory.merge(k, v, Integer::sum));
      } catch (RuntimeException e) {
        skipped(source, e);
        incomplete = true;
      }
    }
    return new Tally(new WorkQueueCounts(sum(byCategory, "inbox"), sum(byCategory, "reviews"), sum(byCategory, "drafts")), incomplete);
  }

  private static void skipped(WorkQueueSource source, RuntimeException e) {
    log.error("Work queue source {} failed; its items are left out", source.getClass().getSimpleName(), e);
  }

  private static int sum(Map<String, Integer> byCategory, String view) {
    return VIEWS.get(view).stream().mapToInt(c -> byCategory.getOrDefault(c, 0)).sum();
  }
}
