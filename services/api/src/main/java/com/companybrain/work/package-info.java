/**
 * Work management: projects and the tasks inside them (ADR 0016). Access to a project combines
 * what every member may do (the project's workspace level) with grants to people and teams; tasks
 * inherit it.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Work")
package com.companybrain.work;
