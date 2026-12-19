package com.companybrain.identity;

import com.companybrain.access.PermissionService;
import com.companybrain.audit.AuditLog;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.TenantContext;
import com.companybrain.shared.Tokens;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

/**
 * SCIM 2.0 user provisioning, so an identity provider can add, rename and switch off people (ADR 0033). A token (shown once,
 * stored only as a hash) belongs to one workspace and can do nothing else: it cannot read content or change roles.
 */
@Service
@Transactional
class Scim {
  static final String USER = "urn:ietf:params:scim:schemas:core:2.0:User";

  private final JdbcClient jdbc;
  private final ExternalMembers members;
  private final Memberships memberships;
  private final PermissionService permissions;
  private final AuditLog audit;

  Scim(JdbcClient jdbc, ExternalMembers members, Memberships memberships, PermissionService permissions, AuditLog audit) {
    this.jdbc = jdbc;
    this.members = members;
    this.memberships = memberships;
    this.permissions = permissions;
    this.audit = audit;
  }

  record TokenView(UUID id, String label, OffsetDateTime createdAt, OffsetDateTime lastUsed, boolean revoked) {}

  record TokenCreated(UUID id, String label, String token) {}

  // ---- tokens (owner) ----------------------------------------------------------------------

  private void requireOwner() {
    if (!permissions.tenantRoles(CurrentUser.require().membershipId()).contains("owner")) throw ApiException.forbidden("Only an owner can manage provisioning tokens.");
  }

  TokenCreated createToken(String label) {
    requireOwner();
    String clean = label == null ? "" : label.strip();
    if (clean.isEmpty() || clean.length() > 80) throw ApiException.badRequest("bad_label", "Give the token a name (up to 80 characters).");
    String token = "scim_" + Tokens.random();
    UUID id = UUID.randomUUID();
    jdbc.sql("insert into scim_tokens (id, tenant_id, label, token_hash, created_by) values (?, ?, ?, ?, ?)")
        .params(id, TenantContext.require(), clean, Tokens.sha256(token), CurrentUser.require().membershipId()).update();
    audit.record("scim.token_created", "scim_token", id, Map.of("label", clean));
    return new TokenCreated(id, clean, token);
  }

  @Transactional(readOnly = true)
  List<TokenView> tokens() {
    requireOwner();
    return jdbc.sql("select id, label, created_at, last_used, revoked_at is not null from scim_tokens order by created_at desc")
        .query((rs, n) -> new TokenView(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, OffsetDateTime.class), rs.getObject(4, OffsetDateTime.class), rs.getBoolean(5))).list();
  }

  void revokeToken(UUID id) {
    requireOwner();
    if (jdbc.sql("update scim_tokens set revoked_at = now() where id = ? and revoked_at is null").param(id).update() == 0) throw ApiException.notFound("Token not found.");
    audit.record("scim.token_revoked", "scim_token", id, Map.of());
  }

  /** Checks a bearer token for this workspace. */
  void authenticate(String header) {
    String token = header != null && header.regionMatches(true, 0, "Bearer ", 0, 7) ? header.substring(7).strip() : "";
    if (token.isEmpty() || jdbc.sql("update scim_tokens set last_used = now() where token_hash = ? and revoked_at is null").param(Tokens.sha256(token)).update() == 0) {
      throw ApiException.unauthorized("A valid provisioning token is required.");
    }
  }

  // ---- users -------------------------------------------------------------------------------

  private Map<String, Object> resource(ExternalMembers.Found f) {
    var out = new LinkedHashMap<String, Object>();
    out.put("schemas", List.of(USER));
    out.put("id", f.membershipId());
    out.put("userName", f.email());
    out.put("name", Map.of("formatted", f.name()));
    out.put("displayName", f.name());
    out.put("emails", List.of(Map.of("value", f.email(), "primary", true)));
    out.put("active", f.active());
    out.put("meta", Map.of("resourceType", "User"));
    return out;
  }

  private static String nameOf(JsonNode body, String email) {
    String formatted = body.path("name").path("formatted").asString("");
    if (formatted.isBlank()) formatted = (body.path("name").path("givenName").asString("") + " " + body.path("name").path("familyName").asString("")).strip();
    if (formatted.isBlank()) formatted = body.path("displayName").asString("");
    return formatted.isBlank() ? email : formatted;
  }

  private static boolean truthy(JsonNode v) {
    return v.isBoolean() ? v.asBoolean() : "true".equalsIgnoreCase(v.asString(""));
  }

  Map<String, Object> list(String filter, int startIndex, int count) {
    var all = new ArrayList<ExternalMembers.Found>();
    String wanted = null;
    if (filter != null && !filter.isBlank()) {
      var m = java.util.regex.Pattern.compile("(?i)^\\s*userName\\s+eq\\s+\"([^\"]+)\"\\s*$").matcher(filter);
      if (!m.matches()) throw new ScimError(400, "invalidFilter", "Only filtering by userName is supported.");
      wanted = m.group(1).toLowerCase(Locale.ROOT);
    }
    if (wanted != null) {
      members.find(wanted).ifPresent(all::add);
    } else {
      for (var m : memberships.list()) {
        if ("member".equals(m.kind())) all.add(new ExternalMembers.Found(m.userId(), m.membershipId(), m.name(), m.email(), "active".equals(m.status())));
      }
    }
    int from = Math.max(0, startIndex - 1);
    var page = all.stream().skip(from).limit(Math.max(0, Math.min(count, 200))).map(this::resource).toList();
    return Map.of("schemas", List.of("urn:ietf:params:scim:api:messages:2.0:ListResponse"), "totalResults", all.size(), "startIndex", startIndex, "itemsPerPage", page.size(), "Resources", page);
  }

  Map<String, Object> get(UUID id) {
    return resource(members.findByMembership(id).orElseThrow(() -> new ScimError(404, null, "User not found.")));
  }

  Map<String, Object> create(JsonNode body, String defaultRole) {
    String email = body.path("userName").asString("");
    if (email.isBlank()) throw new ScimError(400, "invalidValue", "userName is required.");
    String clean = email.strip().toLowerCase(Locale.ROOT);
    if (!clean.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) throw new ScimError(400, "invalidValue", "userName must be an email address.");
    var existing = members.find(clean);
    if (existing.isPresent() && existing.get().active()) throw new ScimError(409, "uniqueness", "That user already exists.");
    var made = members.provision(clean, nameOf(body, clean), defaultRole, "SCIM");
    if (body.has("active") && !truthy(body.path("active"))) members.setActive(made.membershipId(), false, "SCIM");
    return get(made.membershipId());
  }

  Map<String, Object> replace(UUID id, JsonNode body) {
    var f = members.findByMembership(id).orElseThrow(() -> new ScimError(404, null, "User not found."));
    members.rename(f.userId(), nameOf(body, f.email()));
    if (body.has("active")) members.setActive(id, truthy(body.path("active")), "SCIM");
    return get(id);
  }

  Map<String, Object> patch(UUID id, JsonNode body) {
    var f = members.findByMembership(id).orElseThrow(() -> new ScimError(404, null, "User not found."));
    for (JsonNode op : body.path("Operations")) {
      String kind = op.path("op").asString("").toLowerCase(Locale.ROOT);
      if (!kind.equals("replace") && !kind.equals("add")) continue;
      String path = op.path("path").asString("");
      JsonNode value = op.path("value");
      if (path.isEmpty() && value.isObject()) {
        if (value.has("active")) members.setActive(id, truthy(value.path("active")), "SCIM");
        if (value.has("displayName") || value.has("name")) members.rename(f.userId(), nameOf(value, f.name()));
      } else if (path.equalsIgnoreCase("active")) {
        members.setActive(id, truthy(value), "SCIM");
      } else if (path.equalsIgnoreCase("displayName") || path.equalsIgnoreCase("name.formatted")) {
        members.rename(f.userId(), value.asString(""));
      }
    }
    return get(id);
  }

  void delete(UUID id) {
    members.findByMembership(id).orElseThrow(() -> new ScimError(404, null, "User not found."));
    members.setActive(id, false, "SCIM");
  }

  /** The default role for people the provider creates: the single-sign-on setting, or member. */
  String defaultRole() {
    return jdbc.sql("select default_role from sso_connections").query(String.class).optional().orElse("member");
  }

  static final class ScimError extends RuntimeException {
    final int status;
    final String type;

    ScimError(int status, String type, String detail) {
      super(detail);
      this.status = status;
      this.type = type;
    }
  }
}
