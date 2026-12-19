package com.companybrain.studio;

import com.companybrain.inbox.WorkItem;
import com.companybrain.inbox.WorkQueueSource;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** The person's own studio drafts (AI-written, private to them), for Drafts (ADR 0038). */
@Component
class StudioDraftsWorkQueue implements WorkQueueSource {
  private final Studio studio;

  StudioDraftsWorkQueue(Studio studio) {
    this.studio = studio;
  }

  @Override
  public List<WorkItem> items(int limit) {
    return studio.listForQueue().stream().limit(limit)
        .map(d -> new WorkItem(WorkItem.DRAFT, "studio_draft", d.rootId(), d.title().isBlank() ? "Untitled draft" : d.title(),
            "Studio · " + d.kind() + (d.version() > 1 ? " · version " + d.version() : ""), "/ai/studio?draft=" + d.rootId(),
            d.createdAt().toInstant(), null))
        .toList();
  }

  @Override
  public Map<String, Integer> counts() {
    return Map.of(WorkItem.DRAFT, studio.listForQueue().size());
  }
}
