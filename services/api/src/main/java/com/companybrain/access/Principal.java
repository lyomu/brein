package com.companybrain.access;

import java.util.UUID;

/** Someone or something permissions are checked for: a membership (a person in this tenant) or an agent. */
public record Principal(Type type, UUID id) {
  public enum Type { MEMBERSHIP, AGENT }

  public static Principal membership(UUID id) { return new Principal(Type.MEMBERSHIP, id); }
  public static Principal agent(UUID id) { return new Principal(Type.AGENT, id); }

  String db() {
    return type.name().toLowerCase();
  }
}
