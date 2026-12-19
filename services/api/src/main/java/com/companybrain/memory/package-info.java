/**
 * Company memory (ADR 0026): facts people deliberately record, with their source, who may see them,
 * how long they are kept, a history of corrections, and real deletion. It never fills itself from
 * conversations; a person writes each entry.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Memory")
package com.companybrain.memory;
