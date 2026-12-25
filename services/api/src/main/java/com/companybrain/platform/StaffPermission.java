package com.companybrain.platform;

/** One thing a member of the platform team may be allowed to do. */
enum StaffPermission {
  /** See workspaces, figures, health, staff and the audit log. */
  VIEW,
  /** Create, suspend and reactivate workspaces, and send owners an export link. */
  WORKSPACE_MANAGE,
  /** Plans, seats and licence dates. */
  BILLING_MANAGE,
  /** Feature switches. */
  FLAGS_MANAGE,
  /** Schedule, cancel and carry out deletion; place and lift legal holds. */
  WORKSPACE_DELETE,
  /** Staff notes on a workspace, and messages to workspace admins. */
  CONTACT,
  /** Staff accounts, roles and approvals. */
  STAFF_MANAGE,
  /** Ask for break-glass access to a workspace during a security incident; another Owner approves (ADR 0045). */
  BREAK_GLASS
}
