package com.companybrain.governance;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.identity.MemberAdministration;
import com.companybrain.shared.ApiException;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Erases a former member's personal traces from this workspace: their sessions end and they are deactivated, their private
 * history (assistant conversations, drafts, briefings, private memories, notifications) is deleted, their chat messages are
 * blanked, and their job title is cleared. Work they created (tasks, pages, decisions) stays, because it belongs to the
 * company, and the audit log keeps its entries (it is append-only). Their sign-in account is global, so it is left alone.
 */
@Service
@Transactional
public class Erasure {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final MemberAdministration members;
  private final AuditLog audit;

  Erasure(JdbcClient jdbc, PermissionService permissions, MemberAdministration members, AuditLog audit) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.members = members;
    this.audit = audit;
  }

  public Map<String, Integer> erase(UUID membershipId) {
    if (!DataPolicies.isOwner(permissions)) throw ApiException.forbidden("Only an owner can erase a member's data.");
    if (jdbc.sql("select count(*) from memberships where id = ?").param(membershipId).query(Integer.class).single() == 0) throw ApiException.notFound("Member not found.");
    members.deactivate(membershipId);
    var out = new java.util.LinkedHashMap<String, Integer>();
    out.put("assistantConversations", jdbc.sql("delete from ai_conversations where membership_id = ?").param(membershipId).update());
    out.put("drafts", jdbc.sql("delete from studio_drafts where owner_id = ?").param(membershipId).update());
    out.put("briefings", jdbc.sql("delete from briefings where created_by = ?").param(membershipId).update());
    out.put("privateMemories", jdbc.sql("delete from memories where created_by = ? and scope = 'private'").param(membershipId).update());
    out.put("notifications", jdbc.sql("delete from notifications where recipient_id = ?").param(membershipId).update());
    out.put("chatMessages", jdbc.sql("update chat_messages set body = '', deleted_at = coalesce(deleted_at, now()) where author_id = ? and deleted_at is null")
        .param(membershipId).update());
    out.put("profiles", jdbc.sql("update employee_profiles set job_title = null where membership_id = ?").param(membershipId).update());
    audit.record("governance.member_erased", "membership", membershipId, Map.copyOf(out));
    return out;
  }
}
