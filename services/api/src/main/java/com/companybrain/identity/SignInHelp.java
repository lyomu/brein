package com.companybrain.identity;

import com.companybrain.shared.TenantContext;
import java.util.UUID;
import org.springframework.stereotype.Service;

/** What the platform team may do for someone who can't sign in (ADR 0041). The platform module checks who asks and records why. */
@Service
public class SignInHelp {
  private final LoginThrottle throttle;
  private final PasswordResets resets;

  SignInHelp(LoginThrottle throttle, PasswordResets resets) {
    this.throttle = throttle;
    this.resets = resets;
  }

  /**
   * Clears the lock that too many failed sign-ins, or reset requests, put on this address. Sign-in on the shared address
   * names no company (ADR 0052), so its lock is the account's; the platform module has checked the person is a member of
   * this workspace. The older per-workspace counters are cleared too.
   */
  public void clearLockout(UUID tenantId, String email) {
    throttle.succeeded("app", email);
    throttle.succeeded("reset:app", email);
    throttle.succeeded(tenantId.toString(), email);
    throttle.succeeded("reset:" + tenantId, email);
  }

  /** Emails the person a link to choose a new password, as if they had asked for it in that workspace. */
  public void sendPasswordReset(UUID tenantId, String email) {
    throttle.succeeded("reset:app", email);
    throttle.succeeded("reset:" + tenantId, email);
    TenantContext.callAs(tenantId, () -> {
      resets.request(email);
      return null;
    });
  }
}
