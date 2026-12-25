package com.companybrain.access;

import java.util.Optional;
import java.util.UUID;

/**
 * Says whether a person could open a link, and the sharing rule that decides it, without returning anything that is on the page
 * (ADR 0041 decision 34). Each module that owns shareable things implements it for its own links.
 */
public interface AccessExplainer {
  /** {@code level} is what they would hold (viewer, commenter, editor or owner), when they can open it. */
  record Explanation(String resourceType, boolean allowed, String level, String rule) {}

  /** Empty when the path isn't one of this module's links. Runs inside the workspace's transaction. */
  Optional<Explanation> explain(String path, UUID membershipId);
}
