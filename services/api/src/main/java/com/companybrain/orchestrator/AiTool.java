package com.companybrain.orchestrator;

import com.companybrain.shared.Nullable;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Something a model may ask the system to do. A tool runs as the signed-in person, through the
 * same services and permission checks as the screens, so it can never reach more than they can.
 * A tool that changes data is {@link Kind#CHANGE}: the orchestrator never runs it from a model's
 * call; it becomes a step of a proposal that people approve first (ADR 0029, ADR 0054).
 */
public interface AiTool {
  enum Kind { READ, DRAFT, CHANGE }

  String name();

  String description();

  Kind kind();

  /** JSON Schema for the arguments: an object with "properties" and optional "required". */
  Map<String, Object> inputSchema();

  /** Runs the tool for the signed-in person and returns text for the model. Must apply permission checks. */
  String run(Map<String, Object> input);

  // ---- For CHANGE tools: what an approval card and the two-step approval need (ADR 0054) ----------

  /**
   * The record a change touches.
   *
   * @param scope a stable key for the record, such as "project:<id>", shared by steps that touch the same one
   * @param what how the card names it, such as "project Launch (LCH)"
   * @param owners who owns it now; empty when nobody does
   * @param labels display names for ids in the input, keyed by input field
   */
  record Target(@Nullable String scope, String what, List<UUID> owners, Map<String, String> labels) {
    public static final Target NONE = new Target(null, "", List.of(), Map.of());
  }

  /** The record this change touches, as the signed-in person sees it. Refuses if they can't open it. */
  default Target target(Map<String, Object> input) {
    return Target.NONE;
  }

  /** The owners of the record, whoever is looking; recomputed at each decision, since owners change. */
  default List<UUID> ownersOf(Map<String, Object> input) {
    return List.of();
  }

  /** The record's key, such as "project:<id>", whoever is looking; the same as {@link Target#scope()}. */
  default @Nullable String scopeOf(Map<String, Object> input) {
    return null;
  }

  /** How the card names this kind of change, such as "Create a task". */
  default String title() {
    String n = name().replace('_', ' ');
    return Character.toUpperCase(n.charAt(0)) + n.substring(1);
  }

  /** Refuses, without changing anything, unless the signed-in person could make this change by hand. */
  default void check(Map<String, Object> input) {}

  /** Whether this person can open the record, so the card may be shown to them. */
  default boolean visibleTo(Map<String, Object> input, UUID membershipId) {
    return true;
  }

  /**
   * What a change made.
   *
   * @param link where to open it
   * @param undo what the screen calls to undo it, such as {"kind": "task", "id": "..."}; null when it can't be undone
   */
  record Result(String message, @Nullable String link, @Nullable Map<String, String> undo) {}

  /** Makes the change for the signed-in person. */
  default Result change(Map<String, Object> input) {
    return new Result(run(input), null, null);
  }

  /**
   * True when the change only writes this database, so it runs in the same transaction that marks
   * its step done and can't happen twice. A change that leaves it, such as a send, is false and is never retried.
   */
  default boolean transactional() {
    return true;
  }

  /**
   * Someone a change reaches, for the card.
   *
   * @param address the email address, for mail and guests; null for a workspace member reached in the app
   * @param outside not a member of this workspace: sending to them is always its own approval (ADR 0054)
   */
  record Recipient(String name, @Nullable String address, boolean outside) {}

  /** Who this change reaches, such as a message's recipients; empty when it reaches nobody. Shown whoever is looking. */
  default List<Recipient> recipients(Map<String, Object> input) {
    return List.of();
  }

  /**
   * Addresses this change may use although the person didn't type them, such as the people already
   * in the email conversation being answered. Any other outside address must come from the person's own words.
   */
  default java.util.Set<String> knownAddresses(Map<String, Object> input) {
    return java.util.Set.of();
  }

  /** False when the change reaches nobody yet, such as a draft the person sends later themselves. */
  default boolean delivers() {
    return true;
  }

  /** A warning for the card, such as that a sent message can't be taken back; null for none. */
  default @Nullable String warning() {
    return null;
  }

  /**
   * Amounts the change uses that only the person can know, such as what they spent: each must be in
   * their own words, never worked out or taken from a record by the AI. Empty for none.
   */
  default List<java.math.BigDecimal> statedAmounts(Map<String, Object> input) {
    return List.of();
  }

  /** The full text the change will save, such as a document filled from a template, for the card; null for none. */
  default @Nullable String preview(Map<String, Object> input) {
    return null;
  }

  /** The AI feature switch that covers proposing this change (AC-3). */
  default String feature() {
    return "actions";
  }
}
