package com.companybrain.inbox;

import java.util.List;
import java.util.Map;

/**
 * What one feature module contributes to the signed-in person's work queues. Implementations live
 * in their own module and apply that module's own access rules: an item is returned only if this
 * person may open it. Each method runs in its own read-only transaction in the implementation.
 */
public interface WorkQueueSource {
  /** The person's items, newest first, at most {@code limit}. */
  List<WorkItem> items(int limit);

  /** How many items there are, by {@link WorkItem#category()}. Kept cheap: it backs the menu badge. */
  Map<String, Integer> counts();
}
