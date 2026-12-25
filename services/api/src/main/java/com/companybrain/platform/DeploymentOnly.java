package com.companybrain.platform;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A console endpoint that exists in only one kind of deployment (ADR 0043). Our own cloud has billing, revenue and the
 * licence and install records; a self-hosted install has its own check-in instead. Elsewhere the endpoint answers 404.
 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@interface DeploymentOnly {
  Deployment value();

  enum Deployment {
    CLOUD,
    SELF_HOSTED
  }
}
