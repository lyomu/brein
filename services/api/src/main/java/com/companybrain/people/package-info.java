/**
 * People features that build on the organisation module and on shared services that themselves depend on it
 * (AI, files): "who knows about X" and files on a person (ADR 0045). Kept apart so organisation stays below them.
 */
@org.springframework.modulith.ApplicationModule(displayName = "People")
package com.companybrain.people;
