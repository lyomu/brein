package com.companybrain.platform;

import com.companybrain.identity.Passwords;
import com.companybrain.shared.CbProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * Creates the first platform admin from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD when there
 * is none. They must enrol an authenticator app at first sign-in.
 */
@Component
class PlatformBootstrap implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(PlatformBootstrap.class);
  private final PlatformAdmins admins;
  private final Passwords passwords;
  private final CbProperties props;

  PlatformBootstrap(PlatformAdmins admins, Passwords passwords, CbProperties props) {
    this.admins = admins;
    this.passwords = passwords;
    this.props = props;
  }

  @Override
  public void run(ApplicationArguments args) {
    var p = props.platform();
    if (p == null || p.bootstrapEmail() == null || p.bootstrapEmail().isBlank()) return;
    if (admins.count() > 0) return;
    admins.create(p.bootstrapEmail(), "Platform admin", passwords.hash(p.bootstrapPassword()));
    log.info("Created the first platform admin ({}). MFA enrolment is required at first sign-in.", p.bootstrapEmail());
  }
}
