/**
 * Search: one permission-aware index over everything people can look up, with full-text matching
 * now and meaning-based (vector) matching once a model is connected. Owning modules tell the index
 * when an item changes; the index reads the item's tables to build what is searchable (ADR 0011).
 */
@org.springframework.modulith.ApplicationModule(displayName = "Search")
package com.companybrain.search;
