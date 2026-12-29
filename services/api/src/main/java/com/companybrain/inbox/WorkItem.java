package com.companybrain.inbox;

import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * One thing in a person's work queues.
 *
 * @param category which queue it belongs to: task, approval and review (a decision someone waits
 *     for), mention, or draft
 * @param kind what it is, so the screen can choose an icon and the actions it offers
 * @param id the source record's id (for a mention, the notification's id)
 * @param link where to open it; every item links to its source
 * @param at when it reached the person, or when it was last edited for a draft
 * @param due a task's due date
 */
public record WorkItem(
    @Schema(allowableValues = {"task", "approval", "review", "mention", "draft"}) String category,
    @Schema(allowableValues = {"task", "workflow_approval", "leave", "expense", "wiki_suggestion", "mention", "mail_draft", "mail_reply_draft", "studio_draft", "wiki_draft",
        "agent_proposal", "task_comment", "ai_proposal"}) String kind,
    UUID id,
    String title,
    String detail,
    String link,
    Instant at,
    @Nullable LocalDate due) {

  public static final String TASK = "task";
  public static final String APPROVAL = "approval";
  public static final String REVIEW = "review";
  public static final String MENTION = "mention";
  public static final String DRAFT = "draft";
}
