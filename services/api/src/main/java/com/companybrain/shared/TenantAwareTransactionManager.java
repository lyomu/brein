package com.companybrain.shared;

import java.sql.Connection;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.TransactionDefinition;

/**
 * Sets app.tenant_id for the length of each transaction (set_config(..., true) is transaction-local,
 * so a pooled connection never carries one tenant into the next request). With no tenant in context
 * it sets an empty value, which row-level security treats as "no rows": the database fails closed.
 */
public class TenantAwareTransactionManager extends DataSourceTransactionManager {

  public TenantAwareTransactionManager(DataSource dataSource) {
    super(dataSource);
  }

  @Override
  protected void prepareTransactionalConnection(Connection connection, TransactionDefinition definition)
      throws SQLException {
    super.prepareTransactionalConnection(connection, definition);
    try (var statement = connection.prepareStatement("select set_config('app.tenant_id', ?, true)")) {
      statement.setString(1, TenantContext.current().map(Object::toString).orElse(""));
      statement.execute();
    }
  }
}
