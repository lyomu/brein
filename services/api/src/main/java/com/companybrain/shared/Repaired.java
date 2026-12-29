package com.companybrain.shared;

import java.util.Map;
import java.util.UUID;

/**
 * One repair support made in a workspace (ADR 0050): what it touched, a line for people, and the values before and after. Values such
 * as a status, an assignee's name or an access level, never content.
 */
public record Repaired(String targetType, @Nullable UUID targetId, String label, Map<String, Object> before, Map<String, Object> after) {}
