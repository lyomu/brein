package com.companybrain.platform;

import com.companybrain.identity.Passwords;
import com.companybrain.shared.CbProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * Creates the platform admin named by PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD if that
 * account doesn't exist yet. An existing account is never changed (its password stays as set).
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
    if (admins.findByEmail(p.bootstrapEmail()).isPresent()) return;
    admins.create(p.bootstrapEmail(), "Platform admin", passwords.hash(p.bootstrapPassword()));
    log.info("Created platform admin {}.", p.bootstrapEmail());
  }
}
