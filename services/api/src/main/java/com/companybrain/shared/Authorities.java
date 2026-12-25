package com.companybrain.shared;

/** Session authorities. A session that still needs a second factor holds only an MFA_* one. */
public final class Authorities {
  public static final String TENANT_USER = "TENANT_USER";
  public static final String PLATFORM_ADMIN = "PLATFORM_ADMIN";
  /** A read-only support session inside one workspace: only the listed reads work (ADR 0041 decision 31). */
  public static final String SUPPORT = "SUPPORT";
  /** Password checked; the TOTP code is still required. */
  public static final String MFA_PENDING = "MFA_PENDING";
  /** Password checked; MFA must be enrolled before anything else (platform admins). */
  public static final String MFA_SETUP_REQUIRED = "MFA_SETUP_REQUIRED";

  private Authorities() {}
}
