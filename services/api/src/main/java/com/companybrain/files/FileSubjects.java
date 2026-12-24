package com.companybrain.files;

import java.util.Set;
import java.util.UUID;

/** A module's answer to "whose files are these?". Each type of record belongs to exactly one module. */
public interface FileSubjects {
  Set<String> types();

  /** Throws not-found or forbidden, in the module's own words, when the signed-in person may not. */
  void requireView(String type, UUID id);

  void requireEdit(String type, UUID id);
}
