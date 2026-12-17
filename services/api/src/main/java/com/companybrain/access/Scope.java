package com.companybrain.access;

import java.util.UUID;

/** Where a role applies. The tenant scope has no id. */
public record Scope(Type type, UUID id) {
  public enum Type {
    TENANT, ORGANISATION, DEPARTMENT, TEAM, PROJECT;

    public String db() {
      return name().toLowerCase();
    }

    public static Type fromDb(String value) {
      return valueOf(value.toUpperCase());
    }
  }

  public static final Scope TENANT = new Scope(Type.TENANT, null);

  public static Scope organisation(UUID id) { return new Scope(Type.ORGANISATION, id); }
  public static Scope department(UUID id) { return new Scope(Type.DEPARTMENT, id); }
  public static Scope team(UUID id) { return new Scope(Type.TEAM, id); }
}
