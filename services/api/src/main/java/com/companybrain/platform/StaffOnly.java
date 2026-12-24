package com.companybrain.platform;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** What a console endpoint needs. Every signed-in console endpoint must carry this; one without it is refused. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@interface StaffOnly {
  StaffPermission value();

  /** Needs an authenticator code entered in the last five minutes. */
  boolean freshCode() default false;
}
