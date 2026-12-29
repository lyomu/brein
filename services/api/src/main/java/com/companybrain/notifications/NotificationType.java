package com.companybrain.notifications;

import java.util.Arrays;
import java.util.Optional;

/**
 * Every kind of notification, with its defaults. Modules add a constant here when they start
 * notifying; members can change in-app and email delivery per type.
 */
public enum NotificationType {
  TEAM_ADDED("team.added", "Added to a team", "When someone adds you to a team.", true, false),
  ROLE_CHANGED("role.changed", "Your role changed", "When an admin changes your role in this workspace.", true, true),
  REPORTING_CHANGED("reporting.changed", "Reporting lines",
      "When you get a new manager, or someone starts reporting to you.", true, false),
  MEMBER_JOINED("member.joined", "New members", "When someone accepts an invitation. Only for people who manage members.",
      true, false),
  WIKI_SHARED("wiki.shared", "Pages shared with you", "When someone gives you access to a wiki page.", true, true),
  WIKI_COMMENT("wiki.comment", "Comments on pages", "When someone comments on a page you own or a thread you're in.",
      true, false),
  WIKI_UPDATED("wiki.updated", "Edits to pages you follow", "When someone edits a page you chose to follow with Notify me.",
      true, false),
  WIKI_MENTION("wiki.mention", "Mentions in pages", "When someone mentions you in a wiki page you can open.", true, true),
  WIKI_REMINDER("wiki.reminder", "Page reminders", "When a reminder you set on a date in a page is due.", true, true),
  TASK_ASSIGNED("task.assigned", "Tasks assigned to you", "When someone assigns a task to you.", true, true),
  TASK_COMMENT("task.comment", "Comments on your tasks", "When someone comments on a task you created or are assigned.",
      true, false),
  TASK_COMMENT_ASSIGNED("task.comment_assigned", "Comments given to you",
      "When someone gives you a task comment to act on. It stays in your Inbox until it's resolved.", true, true),
  TASK_UNBLOCKED("task.unblocked", "Tasks no longer blocked", "When the last task blocking one of yours is finished.", true, false),
  TASK_MENTIONED("task.mentioned", "Mentions in tasks", "When someone mentions you in a task's description or a comment.", true, true),
  TASK_UPDATED("task.updated", "Changes to tasks you follow", "When the status, assignee or due date of a task you follow changes.", true, false),
  EVENT_INVITED("event.invited", "Event invitations", "When someone invites you to an event.", true, true),
  EVENT_CHANGED("event.changed", "Changes to events you're invited to", "When the time or place of an event you're invited to changes.",
      true, false),
  EVENT_REMINDER("event.reminder", "Event reminders", "Before an event you're going to starts, at the times its organiser chose.", true, true),
  INTEGRATION_FAILED("integration.failed", "Connections that stopped", "When a service you connected keeps failing and automatic syncing stops.", true, true),
  APPROVAL_REQUESTED("approval.requested", "Approvals waiting for you", "When a workflow asks you to approve something.", true, true),
  AUTOMATION_NOTICE("automation.notice", "Workflow messages", "When a workflow sends you a message.", true, false),
  REQUEST_UPDATED("request.updated", "Updates to your requests", "When a request you made is picked up, answered or resolved.", true, true),
  REQUEST_ASSIGNED("request.assigned", "Requests for you to handle", "When a service request is assigned to you or escalated.", true, true),
  PEOPLE_DECISION("people.decision", "Leave and expense decisions", "When your leave or expense request is decided, or one needs your decision.", true, true),
  LIFECYCLE_TASK("lifecycle.task", "Onboarding and offboarding steps", "When a step in someone's onboarding or offboarding is yours.", true, false),
  AI_BUDGET("ai.budget", "AI budget alerts", "When the workspace has used most of its monthly AI budget.", true, true),
  AI_LIMIT("ai.limit", "Your AI limit", "When you, or an agent you own, have used most of a monthly AI limit.", true, true),
  KNOWLEDGE_REVIEW("knowledge.review", "Pages to review", "When a page you created has not been reviewed or edited for a long time.", true, false),
  REMINDER("reminder.due", "Renewals and due dates", "When a contract, licence, invoice, maintenance or customer follow-up you look after is coming up.", true, true),
  BUDGET_ALERT("budget.alert", "Budget alerts", "When a budget you own is nearly spent or overspent.", true, true),
  ALERT_RAISED("alert.raised", "Alerts", "When the system spots a risk, overload or waiting decision that concerns you.", true, false),
  PROJECT_HEALTH("project.health", "Project health reports", "When a project you own is reported as at risk or off track.", true, false),
  GOAL_HEALTH("goal.health", "Goal check-ins", "When a goal you own is checked in as at risk or off track.", true, false),
  MAIL_DOMAIN("mail.domain", "Mail domain problems", "When a verified mail domain stops passing its DNS checks.", true, true),
  MAIL_MAILBOX("mail.mailbox", "Mailbox needs attention", "When a connected mailbox stops syncing.", true, true),
  MAIL_REPLY_DUE("mail.reply_due", "Client replies nearly due", "When a client's message in a shared inbox you work has not been answered and its reply time is nearly up.",
      true, true),
  MAIL_ASSIGNED("mail.assigned", "Shared inbox assignments and mentions", "When a conversation in a shared inbox is assigned to you or you are mentioned in a note.", true, true),
  REPORT_READY("report.ready", "Scheduled reports", "When a report you scheduled has run.", true, false),
  BRIEFING("briefing.ready", "Briefings", "When a scheduled briefing is written for you or someone shares a briefing with you.", true, false),
  ACCESS_REQUESTED("access.requested", "Access requests", "When someone asks for a role and you can decide it.", true, false),
  ACCESS_DECIDED("access.decided", "Access request answers", "When your request for a role is approved or turned down.", true, false),
  CHAT_MENTION("chat.mention", "Chat mentions and direct messages", "When someone mentions you in chat or sends you a direct message.", true, false);

  public final String key;
  public final String label;
  public final String description;
  public final boolean inAppByDefault;
  public final boolean emailByDefault;

  NotificationType(String key, String label, String description, boolean inAppByDefault, boolean emailByDefault) {
    this.key = key;
    this.label = label;
    this.description = description;
    this.inAppByDefault = inAppByDefault;
    this.emailByDefault = emailByDefault;
  }

  public static Optional<NotificationType> byKey(String key) {
    return Arrays.stream(values()).filter(t -> t.key.equals(key)).findFirst();
  }
}
