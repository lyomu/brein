package com.companybrain.platform;

import com.companybrain.identity.Passwords;
import com.companybrain.shared.CbProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * Creates the first Owner, named by PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD, if that account
 * doesn't exist yet. An existing account is never changed (its password and role stay as set).
 */
@Component
class PlatformBootstrap implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(PlatformBootstrap.class);
  private final PlatformDb db;
  private final StaffAccounts accounts;
  private final Passwords passwords;
  private final CbProperties props;

  PlatformBootstrap(PlatformDb db, StaffAccounts accounts, Passwords passwords, CbProperties props) {
    this.db = db;
    this.accounts = accounts;
    this.passwords = passwords;
    this.props = props;
  }

  @Override
  public void run(ApplicationArguments args) {
    db.requireConnection();
    var p = props.platform();
    if (p.bootstrapEmail() == null || p.bootstrapEmail().isBlank()) return;
    if (accounts.findByEmail(p.bootstrapEmail()).isPresent()) return;
    accounts.create(p.bootstrapEmail(), "Platform admin", passwords.hash(p.bootstrapPassword()), StaffRole.OWNER);
    log.info("Created the first platform Owner, {}.", p.bootstrapEmail());
  }
}
