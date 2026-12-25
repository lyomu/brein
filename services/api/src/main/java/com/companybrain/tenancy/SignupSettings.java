package com.companybrain.tenancy;

import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * The platform team's settings for new workspaces (ADR 0041 decision 21): whether anyone may sign up, the plan a new workspace
 * starts on and how long a trial lasts. Read when needed: sign-ups are rare.
 */
@Service
public class SignupSettings {
  public record Current(boolean signupOpen, String defaultPlan, int trialDays, List<String> reservedAddresses) {}

  private final JdbcClient jdbc;

  SignupSettings(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Current current() {
    return jdbc.sql("select signup_open, default_plan, trial_days, reserved_addresses from cb_platform_settings()")
        .query((rs, n) -> new Current(rs.getBoolean(1), rs.getString(2), rs.getInt(3), List.of((String[]) rs.getArray(4).getArray())))
        .optional().orElse(new Current(false, "trial", 14, List.of()));
  }
}
