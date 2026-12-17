package com.companybrain;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

/** Fails if a module reaches into another module's internals or modules depend on each other in a cycle. */
class ModularityTests {
  @Test
  void modulesRespectTheirBoundaries() {
    ApplicationModules.of(CompanyBrainApplication.class).verify();
  }
}
