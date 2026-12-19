/**
 * Data governance (ADR 0033): how long things are kept, exporting a workspace or a person's own data, and erasing a
 * former member's personal traces. The audit log is append-only and is never trimmed by retention.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Governance")
package com.companybrain.governance;
