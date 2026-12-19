package com.companybrain.tenancy;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.TenantContext;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Features the platform can switch off for one workspace. Every flag is on unless the platform admin turned it off. */
@Component
public class FeatureFlags {
  public static final String STUDIO = "studio";
  public static final String SSO = "sso";
  public static final String MEETING_AUDIO = "meeting_audio";
  public static final String AGENTS = "agents";

  /** Name, what it switches. */
  public record Flag(String key, String description) {}

  public static final List<Flag> ALL = List.of(
      new Flag(STUDIO, "The AI writer and creation studio"),
      new Flag(SSO, "Single sign-on settings"),
      new Flag(MEETING_AUDIO, "Uploading meeting recordings for transcription"),
      new Flag(AGENTS, "Running AI agents"));

  private final JdbcClient jdbc;

  FeatureFlags(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public boolean enabled(String flag) {
    return jdbc.sql("select coalesce((feature_flags ->> ?)::boolean, true) from tenants where id = ?").params(flag, TenantContext.require())
        .query(Boolean.class).optional().orElse(true);
  }

  public void require(String flag) {
    if (!enabled(flag)) throw ApiException.conflict("feature_off", "This feature is switched off for your workspace. Ask your platform administrator.");
  }
}
