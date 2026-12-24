package com.companybrain.platform;

import com.companybrain.shared.CbProperties;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import java.util.function.Supplier;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The platform console's own connection (ADR 0041). It signs in to Postgres as a login that can use
 * the platform schema, the tenants table and a few narrow functions, and cannot read workspace
 * content. The pool stays inside this class so the rest of the app never picks it up by accident.
 */
@Component
class PlatformDb implements DisposableBean {
  private final HikariDataSource pool;
  private final JdbcClient jdbc;
  private final TransactionTemplate tx;

  PlatformDb(@Value("${spring.datasource.url}") String url, CbProperties props) {
    var config = new HikariConfig();
    config.setPoolName("platform");
    config.setJdbcUrl(url);
    config.setUsername(props.platform().databaseUser());
    config.setPassword(props.platform().databasePassword());
    config.setMaximumPoolSize(4);
    config.setMinimumIdle(0);
    config.setInitializationFailTimeout(-1); // checked at start-up by requireConnection, with a useful message
    this.pool = new HikariDataSource(config);
    this.jdbc = JdbcClient.create(pool);
    this.tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
  }

  JdbcClient jdbc() {
    return jdbc;
  }

  /** Runs work in one transaction on this connection; joins the current one if there is one. */
  <T> T inTx(Supplier<T> work) {
    return tx.execute(s -> work.get());
  }

  void inTx(Runnable work) {
    tx.executeWithoutResult(s -> work.run());
  }

  void requireConnection() {
    try {
      jdbc.sql("select 1").query(Integer.class).single();
    } catch (RuntimeException e) {
      throw new IllegalStateException("The platform console can't sign in to the database as \"" + pool.getUsername()
          + "\". Create that login or correct DATABASE_PLATFORM_USER and DATABASE_PLATFORM_PASSWORD: see \"Upgrading\" in docs/self-hosting.md.", e);
    }
  }

  @Override
  public void destroy() {
    pool.close();
  }
}
