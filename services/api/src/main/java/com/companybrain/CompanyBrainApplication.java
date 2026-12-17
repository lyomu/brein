package com.companybrain;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.modulith.Modulithic;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Company Brain API: one deployable, split into modules that talk through public types and events. */
@SpringBootApplication
@ConfigurationPropertiesScan
@EnableScheduling
@Modulithic(sharedModules = "shared")
public class CompanyBrainApplication {
  public static void main(String[] args) {
    SpringApplication.run(CompanyBrainApplication.class, args);
  }
}
