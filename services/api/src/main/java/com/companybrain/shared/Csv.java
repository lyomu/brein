package com.companybrain.shared;

import java.util.List;

/** CSV that is safe to open in a spreadsheet: a cell that starts with = + - @ gets a leading quote mark. */
public final class Csv {
  private Csv() {}

  public static String cell(String v) {
    String s = v == null ? "" : v;
    if (!s.isEmpty() && "=+-@\t\r".indexOf(s.charAt(0)) >= 0) s = "'" + s;
    return '"' + s.replace("\"", "\"\"") + '"';
  }

  /** Numbers and dates are written as they are; anything else goes through {@link #cell}. */
  public static String line(Object... values) {
    var sb = new StringBuilder();
    for (Object v : values) {
      if (!sb.isEmpty()) sb.append(',');
      sb.append(v instanceof Number || v instanceof java.time.temporal.Temporal ? v.toString() : cell(v == null ? "" : v.toString()));
    }
    return sb.append("\r\n").toString();
  }

  public static String of(String header, List<String> lines) {
    return header + String.join("", lines);
  }

  /**
   * Reads CSV as spreadsheets write it (RFC 4180): quoted cells may hold commas, quotes ("") and line
   * breaks; lines end in CRLF or LF; a leading byte-order mark is ignored, as are blank lines.
   * A cell that is not closed by its quote mark is refused.
   */
  public static List<List<String>> parse(String text) {
    var rows = new java.util.ArrayList<List<String>>();
    var row = new java.util.ArrayList<String>();
    var cell = new StringBuilder();
    String s = text != null && text.startsWith("\uFEFF") ? text.substring(1) : text == null ? "" : text;
    boolean quoted = false;
    boolean any = false; // something on this line, so an empty last cell still counts
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (quoted) {
        if (c == '"') {
          if (i + 1 < s.length() && s.charAt(i + 1) == '"') {
            cell.append('"');
            i++;
          } else quoted = false;
        } else cell.append(c);
      } else if (c == '"') {
        quoted = true;
        any = true;
      } else if (c == ',') {
        row.add(cell.toString());
        cell.setLength(0);
        any = true;
      } else if (c == '\r' || c == '\n') {
        if (c == '\r' && i + 1 < s.length() && s.charAt(i + 1) == '\n') i++;
        if (any || !cell.isEmpty()) {
          row.add(cell.toString());
          rows.add(row);
        }
        row = new java.util.ArrayList<>();
        cell.setLength(0);
        any = false;
      } else {
        cell.append(c);
      }
    }
    if (quoted) throw ApiException.badRequest("bad_csv", "A quoted cell in the file is never closed.");
    if (any || !cell.isEmpty()) {
      row.add(cell.toString());
      rows.add(row);
    }
    return rows;
  }

  /** 123456 cents as 1234.56, for a spreadsheet to add up. */
  public static java.math.BigDecimal money(long cents) {
    return java.math.BigDecimal.valueOf(cents, 2);
  }
}
