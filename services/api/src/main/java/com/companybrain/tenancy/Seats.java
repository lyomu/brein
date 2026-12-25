package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** The paid seat limit of a workspace. Guests do not take a seat. */
@Component
public class Seats {
  private final JdbcClient jdbc;
  private final Licence licence;
  private final Entitlements entitlements;

  Seats(JdbcClient jdbc, Licence licence, Entitlements entitlements) {
    this.jdbc = jdbc;
    this.licence = licence;
    this.entitlements = entitlements;
  }

  /** Throws when adding one more active member would pass the limit (no limit set means no check). */
  public void requireRoom() {
    licence.requireRoomForOneMore();
    Long found = entitlements.seats(TenantContext.require()).limit();
    if (found == null) return;
    long limit = found;
    int used = jdbc.sql("select count(*) from memberships where status = 'active' and kind = 'member'").query(Integer.class).single();
    if (used >= limit) throw ApiException.conflict("seat_limit", "This workspace has used all " + limit + " seats. Ask your administrator to add seats or deactivate someone.");
  }
}
