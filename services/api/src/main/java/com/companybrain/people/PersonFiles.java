package com.companybrain.people;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.files.FileSubjects;
import com.companybrain.organisation.People;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Files on a person (ADR 0045). "person" holds employee documents such as contracts: seen by the person, their
 * managers up the chain and holders of people.records, and added or removed only with people.records.
 * "person_photo" holds profile pictures: anyone in the workspace sees them; the person and their managers change them.
 */
@Component
class PersonFiles implements FileSubjects {
  private final JdbcClient jdbc;
  private final PermissionService permissions;
  private final People people;

  PersonFiles(JdbcClient jdbc, PermissionService permissions, People people) {
    this.jdbc = jdbc;
    this.permissions = permissions;
    this.people = people;
  }

  @Override
  public Set<String> types() {
    return Set.of("person", "person_photo");
  }

  @Override
  public void requireView(String type, UUID id) {
    UUID me = member(id);
    if ("person_photo".equals(type)) return;
    if (!people.canSeeRecords(me, id)) throw ApiException.notFound("That person's documents aren't shared with you.");
  }

  @Override
  public void requireEdit(String type, UUID id) {
    UUID me = member(id);
    boolean records = permissions.tenantPermissions(Principal.membership(me)).contains(Permissions.PEOPLE_RECORDS);
    if ("person_photo".equals(type)) {
      if (me.equals(id) || records || people.managesUpTheChain(me, id)
          || permissions.can(Principal.membership(me), Permissions.MEMBERS_MANAGE, Scope.TENANT)) return;
      throw ApiException.forbidden("Only the person and their managers can change their photo.");
    }
    if (!records) throw ApiException.forbidden("Only HR can add or remove employee documents.");
  }

  /** The viewer, after checking they are a workspace member and the person exists and isn't a guest. */
  private UUID member(UUID person) {
    UUID me = CurrentUser.require().membershipId();
    permissions.require(Principal.membership(me), Permissions.MEMBERS_VIEW, Scope.TENANT);
    boolean exists = jdbc.sql("select count(*) from memberships where id = ? and kind = 'member'").param(person).query(Integer.class).single() > 0;
    if (!exists) throw ApiException.notFound("That person isn't a member here.");
    return me;
  }
}
