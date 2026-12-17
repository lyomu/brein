package com.companybrain.shared;

/** Session authorities. A session that still needs a second factor holds only an MFA_* one. */
public final class Authorities {
  public static final String TENANT_USER = "TENANT_USER";
  public static final String PLATFORM_ADMIN = "PLATFORM_ADMIN";
  /** Password checked; the TOTP code is still required. */
  public static final String MFA_PENDING = "MFA_PENDING";
  /** Password checked; MFA must be enrolled before anything else (platform admins). */
  public static final String MFA_SETUP_REQUIRED = "MFA_SETUP_REQUIRED";

  private Authorities() {}
}
