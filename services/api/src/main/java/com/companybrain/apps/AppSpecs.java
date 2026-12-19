package com.companybrain.apps;

import com.companybrain.shared.ApiException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Checks that a spec is one of the shapes the platform can run, and that a tracker row or calculator input fits it. */
final class AppSpecs {
  static final JsonMapper JSON = JsonMapper.builder().build();
  static final int MAX_COLUMNS = 20;
  static final int MAX_INPUTS = 20;
  static final int MAX_OUTPUTS = 20;
  private static final List<String> TYPES = List.of("text", "number", "date", "select", "checkbox");
  private static final String KEY = "[a-z][a-z0-9_]{0,29}";

  private AppSpecs() {}

  static JsonNode validate(String kind, Object spec) {
    JsonNode n = JSON.valueToTree(spec == null ? Map.of() : spec);
    if (kind.equals("tracker")) tracker(n);
    else if (kind.equals("calculator")) calculator(n);
    else throw ApiException.badRequest("bad_kind", "Choose a tracker or a calculator.");
    if (JSON.writeValueAsString(n).length() > 20_000) throw ApiException.badRequest("spec_too_big", "That app is too large.");
    return n;
  }

  private static String text(JsonNode n, String field, int max) {
    String v = n.path(field).asString("").strip();
    if (v.isEmpty() || v.length() > max) throw ApiException.badRequest("bad_spec", "Each " + field + " needs 1 to " + max + " characters.");
    return v;
  }

  private static void tracker(JsonNode spec) {
    var cols = spec.path("columns");
    if (!cols.isArray() || cols.isEmpty() || cols.size() > MAX_COLUMNS) throw ApiException.badRequest("bad_spec", "A tracker needs 1 to " + MAX_COLUMNS + " columns.");
    Set<String> keys = new HashSet<>();
    for (JsonNode c : cols) {
      String key = c.path("key").asString("");
      if (!key.matches(KEY)) throw ApiException.badRequest("bad_spec", "A column key is lowercase letters, numbers or _, starting with a letter.");
      if (!keys.add(key)) throw ApiException.badRequest("bad_spec", "Two columns use the key " + key + ".");
      text(c, "label", 60);
      String type = c.path("type").asString("");
      if (!TYPES.contains(type)) throw ApiException.badRequest("bad_spec", "A column type is text, number, date, select or checkbox.");
      if (type.equals("select")) {
        var o = c.path("options");
        if (!o.isArray() || o.isEmpty() || o.size() > 30) throw ApiException.badRequest("bad_spec", "A select column needs 1 to 30 options.");
        for (JsonNode x : o) if (x.asString("").isBlank() || x.asString("").length() > 60) throw ApiException.badRequest("bad_spec", "An option needs 1 to 60 characters.");
      }
    }
  }

  private static void calculator(JsonNode spec) {
    var in = spec.path("inputs");
    var out = spec.path("outputs");
    if (!in.isArray() || in.isEmpty() || in.size() > MAX_INPUTS) throw ApiException.badRequest("bad_spec", "A calculator needs 1 to " + MAX_INPUTS + " inputs.");
    if (!out.isArray() || out.isEmpty() || out.size() > MAX_OUTPUTS) throw ApiException.badRequest("bad_spec", "A calculator needs 1 to " + MAX_OUTPUTS + " results.");
    Set<String> names = new HashSet<>();
    for (JsonNode i : in) {
      String key = i.path("key").asString("");
      if (!key.matches(KEY) || !names.add(key)) throw ApiException.badRequest("bad_spec", "Each input needs its own key (lowercase letters, numbers, _).");
      text(i, "label", 60);
      if (i.has("default") && !i.path("default").isNumber()) throw ApiException.badRequest("bad_spec", "An input's default must be a number.");
    }
    for (JsonNode o : out) {
      String key = o.path("key").asString("");
      if (!key.matches(KEY) || !names.add(key)) throw ApiException.badRequest("bad_spec", "Each result needs its own key, different from the inputs.");
      text(o, "label", 60);
      try {
        Formula.check(o.path("formula").asString(""), new HashSet<>(names.stream().filter(n -> !n.equals(key)).toList()));
      } catch (Formula.FormulaException e) {
        throw ApiException.badRequest("bad_formula", "Result " + key + ": " + e.getMessage());
      }
    }
  }

  /** The row's values, checked against the tracker's columns. Unknown keys are refused; empty values are dropped. */
  static Map<String, Object> row(JsonNode spec, Map<String, Object> data) {
    var out = new LinkedHashMap<String, Object>();
    var known = new HashMap<String, JsonNode>();
    for (JsonNode c : spec.path("columns")) known.put(c.path("key").asString(), c);
    for (var e : (data == null ? Map.<String, Object>of() : data).entrySet()) {
      JsonNode col = known.get(e.getKey());
      if (col == null) throw ApiException.badRequest("bad_row", "There is no column called " + e.getKey() + ".");
      Object v = e.getValue();
      if (v == null || (v instanceof String s && s.isBlank())) continue;
      switch (col.path("type").asString()) {
        case "number" -> {
          if (!(v instanceof Number) && !(v instanceof String s2 && s2.strip().matches("-?\\d+(\\.\\d+)?"))) throw ApiException.badRequest("bad_row", col.path("label").asString() + " must be a number.");
          out.put(e.getKey(), v instanceof Number ? v : Double.parseDouble(((String) v).strip()));
        }
        case "checkbox" -> {
          if (!(v instanceof Boolean)) throw ApiException.badRequest("bad_row", col.path("label").asString() + " must be yes or no.");
          out.put(e.getKey(), v);
        }
        case "date" -> {
          try {
            out.put(e.getKey(), java.time.LocalDate.parse(String.valueOf(v)).toString());
          } catch (java.time.format.DateTimeParseException ex) {
            throw ApiException.badRequest("bad_row", col.path("label").asString() + " must be a date like 2026-03-31.");
          }
        }
        case "select" -> {
          boolean ok = false;
          for (JsonNode o : col.path("options")) if (o.asString("").equals(String.valueOf(v))) ok = true;
          if (!ok) throw ApiException.badRequest("bad_row", col.path("label").asString() + " must be one of its options.");
          out.put(e.getKey(), String.valueOf(v));
        }
        default -> {
          String s3 = String.valueOf(v).strip();
          if (s3.length() > 2000) throw ApiException.badRequest("bad_row", col.path("label").asString() + " is too long.");
          out.put(e.getKey(), s3);
        }
      }
    }
    return out;
  }
}
