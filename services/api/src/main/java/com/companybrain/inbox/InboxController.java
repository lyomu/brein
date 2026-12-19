package com.companybrain.inbox;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/inbox")
class InboxController {
  private final WorkQueues queues;

  InboxController(WorkQueues queues) {
    this.queues = queues;
  }

  /** One of the person's queues: inbox (what needs you), reviews (decisions waiting on you) or drafts. */
  @GetMapping
  WorkQueues.WorkQueueView view(@RequestParam(defaultValue = "inbox") String view) {
    return queues.view(view);
  }

  /** The three counts for the menu badges. */
  @GetMapping("/counts")
  WorkQueues.WorkQueueCounts counts() {
    return queues.counts();
  }
}
