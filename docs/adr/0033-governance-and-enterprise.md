# 0033. Governance and enterprise (Phase 5, first bundle)

Status: proposed, for the owner to review. Covers p5-01 to p5-06 as they are built; each section says what was decided and why.

## p5-02 Custom roles, temporary access, access requests

- **Custom roles** are a named set of the workspace's existing permissions (seven today: see the people directory, invite, manage members, manage the organisation, manage roles, read the audit log, manage agents). They live in the same `roles` table as the built-in roles, flagged custom, and work everywhere a built-in role works (including "change someone's role").
- **No climbing.** Nobody can create a role, grant a role, or approve a request for something that carries a permission they do not hold themselves. This blocks the classic trick of a role manager making themselves more powerful.
- **Temporary access** is an extra role assignment with an expiry. It stops counting the moment it expires (every permission lookup ignores expired rows), so there is no gap while waiting for a clean-up job. An hourly job removes expired rows and writes one audit entry.
- **Access requests:** a member asks for a role for 1 to 90 days with a reason; anyone who can manage roles answers. Nobody answers their own request; the owner role can't be requested; guests can't ask. Approval creates the temporary assignment; both outcomes notify the requester and are audited.
- **Consequence:** the permission list is short because other modules mostly check "manager or not". Later modules (finance, CRM, reports) add their own permission names so custom roles become more useful.
- **Not built:** access requests for a single wiki page or project (owners already share those directly); role templates; approvals by more than one person.
