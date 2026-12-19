package com.companybrain.orchestrator;

import java.util.Optional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Checks a model's final answer. Returns what is wrong, or empty when it is fine. */
@FunctionalInterface
public interface Validator {
  Optional<String> check(String answer);

  static Validator nonEmpty() {
    return answer -> answer == null || answer.isBlank() ? Optional.of("The answer was empty.") : Optional.empty();
  }

  static Validator maxChars(int max) {
    return answer -> answer.length() > max ? Optional.of("The answer is longer than " + max + " characters.") : Optional.empty();
  }

  /** The answer must be one JSON object with these keys. */
  static Validator jsonObject(String... keys) {
    var mapper = JsonMapper.builder().build();
    return answer -> {
      String text = answer.strip();
      if (text.startsWith("```")) text = text.replaceFirst("^```[a-zA-Z]*\\s*", "").replaceFirst("```\\s*$", "").strip();
      JsonNode node;
      try {
        node = mapper.readTree(text);
      } catch (RuntimeException e) {
        return Optional.of("The answer is not valid JSON.");
      }
      if (node == null || !node.isObject()) return Optional.of("The answer must be one JSON object.");
      for (String key : keys) {
        if (!node.has(key)) return Optional.of("The JSON object is missing \"" + key + "\".");
      }
      return Optional.empty();
    };
  }

  default Validator and(Validator other) {
    return answer -> {
      var first = check(answer);
      return first.isPresent() ? first : other.check(answer);
    };
  }
}
