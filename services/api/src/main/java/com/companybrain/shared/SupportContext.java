package com.companybrain.shared;

import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * The support session behind the current request, if any (ADR 0041 decisions 29-35). Set for the length of one request once the
 * session has been checked against the database, so revoking it works on the next request. A support session is read-only and
 * belongs to nobody in the workspace: its id stands in where a membership id would go, and it holds no roles or grants.
 */
public final class SupportContext {
  /** The areas a workspace can open to support. */
  public static final String WORK = "work";
  public static final String SETTINGS = "settings";

  /** The repairs a workspace can let support make (ADR 0050), and the kinds of access. */
  public static final Set<String> REPAIRS = Set.of("restore", "workflow", "sharing", "integrations");
  public static final String GRANT = "grant";
  public static final String BREAK_GLASS = "break_glass";

  public record Session(UUID id, UUID tenantId, UUID staffId, String staffName, Set<String> areas, OffsetDateTime endsAt, Set<String> repairs,
      String kind) {
    public boolean opens(String area) {
      return areas.contains(area);
    }

    public boolean mayRepair(String repair) {
      return repairs.contains(repair);
    }
  }

  private static final ThreadLocal<Session> CURRENT = new ThreadLocal<>();

  private SupportContext() {}

  public static Optional<Session> current() {
    return Optional.ofNullable(CURRENT.get());
  }

  /** Whether this request is a support session that the workspace opened the area to. */
  public static boolean opens(String area) {
    Session s = CURRENT.get();
    return s != null && s.opens(area);
  }

  /** Whether an id that would be a membership is in fact the current support session. */
  public static boolean is(UUID membershipId) {
    Session s = CURRENT.get();
    return s != null && s.id().equals(membershipId);
  }

  public static void set(Session session) {
    CURRENT.set(session);
  }

  public static void clear() {
    CURRENT.remove();
  }
}
