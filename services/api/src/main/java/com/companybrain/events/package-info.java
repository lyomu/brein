/**
 * Domain events through a transactional outbox: written with the change, then published to Redis
 * by a background worker with retries and a dead-letter state.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Events")
package com.companybrain.events;
