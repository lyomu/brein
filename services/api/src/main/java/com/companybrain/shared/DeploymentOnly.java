package com.companybrain.shared;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.web.method.HandlerMethod;

/**
 * An endpoint that exists in only one kind of deployment (ADR 0043). Our own cloud has billing, revenue, the licence and
 * install records and support access; a self-hosted install has its own check-in instead. Elsewhere the endpoint answers
 * 404. On a class it covers every endpoint in it; one on a method wins.
 */
@Target({ElementType.TYPE, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
public @interface DeploymentOnly {
  Deployment value();

  enum Deployment {
    CLOUD,
    SELF_HOSTED
  }

  /** Reads the marker for a request's handler, from its method or else its class. */
  final class Check {
    private Check() {}

    /** Whether the endpoint behind a handler is missing from this deployment. */
    public static boolean missing(Object handler, boolean selfHosted) {
      if (!(handler instanceof HandlerMethod method)) return false;
      var only = method.getMethodAnnotation(DeploymentOnly.class);
      if (only == null) only = method.getBeanType().getAnnotation(DeploymentOnly.class);
      return only != null && (only.value() == Deployment.SELF_HOSTED) != selfHosted;
    }
  }
}
