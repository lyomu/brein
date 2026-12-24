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

  /** 123456 cents as 1234.56, for a spreadsheet to add up. */
  public static java.math.BigDecimal money(long cents) {
    return java.math.BigDecimal.valueOf(cents, 2);
  }
}
