package com.companybrain.apps;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A tiny arithmetic language for calculator apps: numbers, names, + - * / ^, brackets and the functions
 * min, max, round, abs. It is parsed by hand and evaluated over numbers only: there is no way to reach
 * anything but the values given to it. Errors are reported as {@link FormulaException} with a plain message.
 */
final class Formula {
  static final class FormulaException extends RuntimeException {
    FormulaException(String m) {
      super(m);
    }
  }

  private static final Set<String> FUNCTIONS = Set.of("min", "max", "round", "abs");
  private static final int MAX_LENGTH = 300;

  private final String src;
  private final Map<String, Double> vars;
  private final boolean checkOnly;
  private int pos;

  private Formula(String src, Map<String, Double> vars, boolean checkOnly) {
    this.src = src;
    this.vars = vars;
    this.checkOnly = checkOnly;
  }

  /** The value of the formula. Divide-by-zero and the like give NaN rather than an error. */
  static double evaluate(String formula, Map<String, Double> vars) {
    return run(formula, vars, false);
  }

  /** Throws if the formula is malformed or uses a name not in {@code names}. */
  static void check(String formula, Set<String> names) {
    var vars = new java.util.HashMap<String, Double>();
    for (String n : names) vars.put(n, 1.0);
    run(formula, vars, true);
  }

  private static double run(String formula, Map<String, Double> vars, boolean checkOnly) {
    if (formula == null || formula.isBlank()) throw new FormulaException("A formula can't be empty.");
    if (formula.length() > MAX_LENGTH) throw new FormulaException("A formula can be at most " + MAX_LENGTH + " characters.");
    var f = new Formula(formula, vars, checkOnly);
    double v = f.expr(0);
    f.skip();
    if (f.pos < f.src.length()) throw new FormulaException("Unexpected '" + f.src.charAt(f.pos) + "' in the formula.");
    return v;
  }

  private void skip() {
    while (pos < src.length() && Character.isWhitespace(src.charAt(pos))) pos++;
  }

  private boolean eat(char c) {
    skip();
    if (pos < src.length() && src.charAt(pos) == c) {
      pos++;
      return true;
    }
    return false;
  }

  // expr := term (('+'|'-') term)* ; depth guards against pathological nesting
  private double expr(int depth) {
    if (depth > 40) throw new FormulaException("That formula is nested too deeply.");
    double v = term(depth);
    while (true) {
      if (eat('+')) v += term(depth);
      else if (eat('-')) v -= term(depth);
      else return v;
    }
  }

  private double term(int depth) {
    double v = power(depth);
    while (true) {
      if (eat('*')) v *= power(depth);
      else if (eat('/')) {
        double d = power(depth);
        v = d == 0 ? Double.NaN : v / d;
      } else return v;
    }
  }

  private double power(int depth) {
    double base = unary(depth);
    if (eat('^')) return Math.pow(base, power(depth));
    return base;
  }

  private double unary(int depth) {
    if (eat('-')) return -unary(depth);
    if (eat('+')) return unary(depth);
    return atom(depth);
  }

  private double atom(int depth) {
    skip();
    if (pos >= src.length()) throw new FormulaException("The formula ends too soon.");
    char c = src.charAt(pos);
    if (c == '(') {
      pos++;
      double v = expr(depth + 1);
      if (!eat(')')) throw new FormulaException("A bracket is not closed.");
      return v;
    }
    if (Character.isDigit(c) || c == '.') {
      int start = pos;
      while (pos < src.length() && (Character.isDigit(src.charAt(pos)) || src.charAt(pos) == '.')) pos++;
      try {
        return Double.parseDouble(src.substring(start, pos));
      } catch (NumberFormatException e) {
        throw new FormulaException("'" + src.substring(start, pos) + "' is not a number.");
      }
    }
    if (Character.isLetter(c) || c == '_') {
      int start = pos;
      while (pos < src.length() && (Character.isLetterOrDigit(src.charAt(pos)) || src.charAt(pos) == '_')) pos++;
      String name = src.substring(start, pos);
      if (eat('(')) {
        if (!FUNCTIONS.contains(name)) throw new FormulaException("Unknown function " + name + ". Use min, max, round or abs.");
        var args = new ArrayList<Double>();
        if (!eat(')')) {
          do args.add(expr(depth + 1)); while (eat(','));
          if (!eat(')')) throw new FormulaException("A bracket is not closed.");
        }
        return apply(name, args);
      }
      if (!vars.containsKey(name)) throw new FormulaException("Unknown name " + name + ". Use an input or an earlier result.");
      return vars.get(name);
    }
    throw new FormulaException("Unexpected '" + c + "' in the formula.");
  }

  private double apply(String fn, List<Double> a) {
    switch (fn) {
      case "abs" -> {
        need(fn, a, 1, 1);
        return Math.abs(a.get(0));
      }
      case "round" -> {
        need(fn, a, 1, 2);
        double places = a.size() == 2 ? a.get(1) : 0;
        if (places < 0 || places > 8) throw new FormulaException("round can keep 0 to 8 decimal places.");
        double m = Math.pow(10, places);
        return Math.round(a.get(0) * m) / m;
      }
      default -> {
        need(fn, a, 1, 20);
        double r = a.get(0);
        for (double x : a) r = fn.equals("min") ? Math.min(r, x) : Math.max(r, x);
        return r;
      }
    }
  }

  private static void need(String fn, List<Double> a, int min, int max) {
    if (a.size() < min || a.size() > max) throw new FormulaException(fn + " takes " + (min == max ? String.valueOf(min) : min + " to " + max) + " values.");
  }
}
