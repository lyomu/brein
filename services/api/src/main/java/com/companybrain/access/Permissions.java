package com.companybrain.access;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** Permission names and the system roles every tenant starts with. */
public final class Permissions {
  public static final String MEMBERS_VIEW = "members.view";
  public static final String MEMBERS_INVITE = "members.invite";
  public static final String MEMBERS_MANAGE = "members.manage";
  public static final String ORG_MANAGE = "org.manage";
  public static final String ROLES_MANAGE = "roles.manage";
  public static final String AUDIT_READ = "audit.read";
  public static final String AGENTS_MANAGE = "agents.manage";
  public static final String FINANCE_MANAGE = "finance.manage";
  public static final String CRM_MANAGE = "crm.manage";
  /** See and change employee records: employment details, documents and employment history (ADR 0045). */
  public static final String PEOPLE_RECORDS = "people.records";

  public static final Set<String> ALL =
      Set.of(MEMBERS_VIEW, MEMBERS_INVITE, MEMBERS_MANAGE, ORG_MANAGE, ROLES_MANAGE, AUDIT_READ, AGENTS_MANAGE, FINANCE_MANAGE, CRM_MANAGE, PEOPLE_RECORDS);

  /** Key, display name, permissions. Guests get no role: they only see what is shared with them. */
  public record SystemRole(String key, String name, Set<String> permissions) {}

  public static final List<SystemRole> SYSTEM_ROLES = List.of(
      new SystemRole("owner", "Owner", ALL),
      new SystemRole("admin", "Admin", Set.of(MEMBERS_VIEW, MEMBERS_INVITE, MEMBERS_MANAGE, ORG_MANAGE, AUDIT_READ, AGENTS_MANAGE, FINANCE_MANAGE, CRM_MANAGE, PEOPLE_RECORDS)),
      new SystemRole("manager", "Manager", Set.of(MEMBERS_VIEW, MEMBERS_INVITE, ORG_MANAGE)),
      new SystemRole("member", "Member", Set.of(MEMBERS_VIEW)));

  public static final Map<String, SystemRole> BY_KEY =
      SYSTEM_ROLES.stream().collect(java.util.stream.Collectors.toUnmodifiableMap(SystemRole::key, r -> r));

  private Permissions() {}
}
