package com.companybrain.orchestrator;

import com.companybrain.business.BusinessForAi;
import com.companybrain.operations.OperationsForAi;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Requests, leave and money for AI actions (AA-1 part 4, ADR 0054): a service request, leave, an
 * expense claim, a purchase order and a draft customer invoice. Each one only sends the request in the
 * person's name, through the approvals its area already has, so the card needs only their own
 * approval; the people who decide such requests still decide them on their own screens. Amounts the
 * person spends or orders must be in their own words; conversion, tax and totals are the services'.
 */
@Configuration
class RequestTools {
  private static Map<String, Object> schema(Map<String, Object> props, String... required) {
    return Map.of("type", "object", "properties", props, "required", List.of(required));
  }

  private static Map<String, Object> string(String description) {
    return Map.of("type", "string", "description", description);
  }

  private static Map<String, Object> props(Object... pairs) {
    var out = new LinkedHashMap<String, Object>();
    for (int i = 0; i < pairs.length; i += 2) out.put((String) pairs[i], pairs[i + 1]);
    return out;
  }

  private static AiTool lookup(String name, String description, Map<String, Object> schema, java.util.function.Function<Map<String, Object>, String> run) {
    return new AiTool() {
      @Override public String name() { return name; }
      @Override public String description() { return description; }
      @Override public Kind kind() { return Kind.READ; }
      @Override public Map<String, Object> inputSchema() { return schema; }
      @Override public String run(Map<String, Object> input) {
        try {
          return run.apply(input);
        } catch (ApiException e) {
          return "Not allowed or not found.";
        }
      }
    };
  }

  private static Optional<UUID> optionalId(Map<String, Object> in, String key) {
    Object v = in.get(key);
    if (v == null || String.valueOf(v).isBlank()) return Optional.empty();
    try {
      return Optional.of(UUID.fromString(String.valueOf(v).strip()));
    } catch (IllegalArgumentException e) {
      throw ApiException.badRequest("bad_id", "That is not a valid " + key + ".");
    }
  }

  private static UUID id(Map<String, Object> in, String key) {
    return optionalId(in, key).orElseThrow(() -> ApiException.badRequest("bad_id", "That is not a valid " + key + "."));
  }

  private static @Nullable String text(Map<String, Object> in, String key) {
    Object v = in.get(key);
    return v == null || String.valueOf(v).isBlank() ? null : String.valueOf(v).strip();
  }

  private static String required(Map<String, Object> in, String key, int max, String what) {
    String t = text(in, key);
    if (t == null) throw ApiException.badRequest("missing_field", "Fill in " + what + ".");
    if (t.length() > max) throw ApiException.badRequest("too_long", "Keep " + what + " under " + max + " characters.");
    return t;
  }

  private static @Nullable LocalDate date(Map<String, Object> in, String key) {
    String t = text(in, key);
    if (t == null) return null;
    try {
      return LocalDate.parse(t);
    } catch (DateTimeParseException e) {
      throw ApiException.badRequest("bad_date", "Write " + key + " as a date such as 2027-01-31.");
    }
  }

  private static LocalDate requiredDate(Map<String, Object> in, String key) {
    LocalDate d = date(in, key);
    if (d == null) throw ApiException.badRequest("missing_field", "Give " + key + " as a date such as 2027-01-31.");
    return d;
  }

  /** An amount as the person said it, such as 45.50 or 1,200: above zero, at most two decimals. */
  static BigDecimal amount(Map<String, Object> in) {
    String t = text(in, "amount");
    if (t == null) throw ApiException.badRequest("missing_field", "Give the amount the person said.");
    try {
      var a = new BigDecimal(t.replaceAll("[,' ]", ""));
      if (a.signum() <= 0 || a.scale() > 2 || a.compareTo(BigDecimal.valueOf(100_000_000)) > 0) throw new NumberFormatException();
      return a;
    } catch (NumberFormatException e) {
      throw ApiException.badRequest("bad_amount", "Give the amount as a number above zero, such as 45.50.");
    }
  }

  static long cents(BigDecimal amount) {
    return amount.movePointRight(2).longValueExact();
  }

  private static @Nullable String currency(Map<String, Object> in) {
    String c = text(in, "currency");
    if (c == null) return null;
    c = c.toUpperCase(Locale.ROOT);
    if (!c.matches("[A-Z]{3}")) throw ApiException.badRequest("bad_currency", "Give the currency as a three-letter code, such as KES or USD.");
    return c;
  }

  /** "key: value" lines for a form's answers. */
  static Map<String, String> answers(@Nullable Object v) {
    var out = new LinkedHashMap<String, String>();
    if (v == null) return out;
    for (String line : String.valueOf(v).split("\\R")) {
      int i = line.indexOf(':');
      if (i <= 0) continue;
      String key = line.substring(0, i).strip();
      String value = line.substring(i + 1).strip();
      if (!key.isEmpty() && !value.isEmpty()) out.put(key, value);
    }
    if (out.size() > 50) throw ApiException.badRequest("too_many", "A form has at most 50 answers.");
    return out;
  }

  /** A change made in the person's own name through an area's own approvals: one approval on the card. */
  private abstract static class Change implements AiTool {
    private final String name;
    private final String title;
    private final String description;
    private final Map<String, Object> schema;

    Change(String name, String title, String description, Map<String, Object> schema) {
      this.name = name;
      this.title = title;
      this.description = description;
      this.schema = schema;
    }

    @Override public String name() { return name; }
    @Override public String title() { return title; }
    @Override public String description() { return description; }
    @Override public Kind kind() { return Kind.CHANGE; }
    @Override public Map<String, Object> inputSchema() { return schema; }
    @Override public String run(Map<String, Object> in) { return change(in).message(); }
  }

  // ---- Lookups ----------------------------------------------------------------------------------

  @Bean
  AiTool findRequestForms(OperationsForAi ops) {
    return lookup("find_request_forms", "List the service desk's request forms, with each field's key, type, whether it is required and its choices.",
        schema(Map.of()), in -> ops.findForms());
  }

  @Bean
  AiTool myLeave(OperationsForAi ops) {
    return lookup("my_leave", "List the leave types the person can take, with their ids and the days left this year.", schema(Map.of()), in -> ops.findLeaveTypes());
  }

  @Bean
  AiTool findBudgets(OperationsForAi ops) {
    return lookup("find_budgets", "List this year's budgets an expense can be charged to, with their ids.", schema(Map.of()), in -> ops.findBudgets());
  }

  @Bean
  AiTool findSuppliers(BusinessForAi business) {
    return lookup("find_suppliers", "List the active vendors and cost centres a purchase order can use, with their ids.", schema(Map.of()), in -> business.findSuppliers());
  }

  @Bean
  AiTool findInvoiceable(BusinessForAi business) {
    return lookup("find_invoiceable", "List a customer's accepted quotes and contracts that can be invoiced, with their ids.",
        schema(Map.of("customerId", string("The customer, from find_customers.")), "customerId"), in -> business.invoiceable(id(in, "customerId")));
  }

  // ---- Requests and leave -----------------------------------------------------------------------

  @Bean
  AiTool submitRequest(OperationsForAi ops) {
    var schema = schema(props(
        "formId", string("The form, from find_request_forms."),
        "answers", string("The form's answers the person gave, one per line as field key: value. Leave out what they didn't say."),
        "priority", string("low, normal, high or urgent. Normal unless the person said otherwise.")), "formId");
    return new Change("submit_request", "Send a service request",
        "Propose sending a service request in the person's name, on one of the service desk's forms. The desk handles it from there.", schema) {
      @Override public String warning() { return "Once sent, the service desk sees it at once. Ask them to close it if it isn't needed."; }

      private @Nullable String priority(Map<String, Object> in) {
        String p = text(in, "priority");
        if (p == null) return null;
        p = p.toLowerCase(Locale.ROOT);
        if (!List.of("low", "normal", "high", "urgent").contains(p)) throw ApiException.badRequest("bad_priority", "Choose low, normal, high or urgent.");
        return p;
      }

      @Override public void check(Map<String, Object> in) {
        ops.checkAnswers(id(in, "formId"), answers(in.get("answers")));
        priority(in);
      }

      @Override public Target target(Map<String, Object> in) {
        UUID form = id(in, "formId");
        var labels = new LinkedHashMap<String, String>();
        labels.put("formId", ops.formLabel(form));
        labels.put("answers", ops.answersLabel(form, answers(in.get("answers"))));
        return new Target(null, "the " + ops.formLabel(form) + " form", List.of(), labels);
      }

      @Override public Result change(Map<String, Object> in) {
        var made = ops.submitRequest(id(in, "formId"), answers(in.get("answers")), priority(in));
        return new Result(made.message(), made.link(), null);
      }
    };
  }

  @Bean
  AiTool requestLeave(OperationsForAi ops) {
    var schema = schema(props(
        "leaveTypeId", string("The leave type, from my_leave."),
        "from", string("The first day, as 2027-01-31."),
        "to", string("The last day, as 2027-02-04. The same as from for one day."),
        "reason", string("Optional: the reason the person gave.")), "leaveTypeId", "from", "to");
    return new Change("request_leave", "Ask for leave",
        "Propose asking for leave in the person's name. Their manager decides it on the leave screen.", schema) {
      @Override public String warning() { return "Your manager decides it. Weekends don't count as leave days."; }

      @Override public void check(Map<String, Object> in) {
        ops.checkLeave(id(in, "leaveTypeId"), requiredDate(in, "from"), requiredDate(in, "to"));
        String r = text(in, "reason");
        if (r != null && r.length() > 500) throw ApiException.badRequest("too_long", "Keep the reason under 500 characters.");
      }

      @Override public Target target(Map<String, Object> in) {
        var labels = new LinkedHashMap<String, String>();
        labels.put("leaveTypeId", ops.leaveTypeLabel(id(in, "leaveTypeId")));
        LocalDate from = requiredDate(in, "from");
        LocalDate to = requiredDate(in, "to");
        int days = OperationsForAi.workingDays(from, to);
        labels.put("to", to + " (" + days + (days == 1 ? " working day)" : " working days)"));
        return new Target(null, "your leave", List.of(), labels);
      }

      @Override public Result change(Map<String, Object> in) {
        var made = ops.requestLeave(id(in, "leaveTypeId"), requiredDate(in, "from"), requiredDate(in, "to"), text(in, "reason"));
        return new Result(made.message(), made.link(), Map.of("kind", "leave", "id", made.id().toString()));
      }
    };
  }

  // ---- Money ------------------------------------------------------------------------------------

  @Bean
  AiTool claimExpense(OperationsForAi ops) {
    var schema = schema(props(
        "amount", string("What the person spent, exactly as they said it, such as 45.50. Never work it out or take it from a record."),
        "currency", string("Optional: the three-letter currency they named, such as USD. The workspace's own currency when empty."),
        "category", string("What it was for, in a word or two, such as Travel or Meals."),
        "merchant", string("Optional: where they spent it."),
        "description", string("Optional: what it was, in the person's words."),
        "spentOn", string("Optional: the day it was spent, as 2027-01-31."),
        "budgetId", string("Optional: the budget to charge, from find_budgets, if the person named one.")), "amount", "category");
    return new Change("claim_expense", "Claim an expense",
        "Propose an expense claim in the person's name. It goes through the expense approvals; add the receipt on its page afterwards.", schema) {
      @Override public List<BigDecimal> statedAmounts(Map<String, Object> in) { return List.of(amount(in)); }
      @Override public String warning() { return "It goes to the expense approvals. Add the receipt on its page. Any other currency is converted at the day's rate."; }

      @Override public void check(Map<String, Object> in) {
        ops.requireMember();
        amount(in);
        currency(in);
        required(in, "category", 40, "the category");
        String m = text(in, "merchant");
        if (m != null && m.length() > 120) throw ApiException.badRequest("too_long", "Keep the merchant under 120 characters.");
        String d = text(in, "description");
        if (d != null && d.length() > 1000) throw ApiException.badRequest("too_long", "Keep the description under 1,000 characters.");
        LocalDate on = date(in, "spentOn");
        if (on != null && on.isAfter(LocalDate.now().plusDays(1))) throw ApiException.badRequest("bad_date", "The day it was spent can't be in the future.");
        optionalId(in, "budgetId").ifPresent(ops::budgetLabel);
      }

      @Override public Target target(Map<String, Object> in) {
        var labels = new LinkedHashMap<String, String>();
        optionalId(in, "budgetId").ifPresent(b -> labels.put("budgetId", ops.budgetLabel(b)));
        return new Target(null, "your expenses", List.of(), labels);
      }

      @Override public Result change(Map<String, Object> in) {
        var made = ops.requestExpense(optionalId(in, "budgetId").orElse(null), cents(amount(in)), currency(in), required(in, "category", 40, "the category"),
            text(in, "merchant"), text(in, "description"), date(in, "spentOn"));
        return new Result(made.message(), made.link(), Map.of("kind", "expense", "id", made.id().toString()));
      }
    };
  }

  @Bean
  AiTool requestPurchaseOrder(BusinessForAi business) {
    var schema = schema(props(
        "vendorId", string("The vendor, from find_suppliers."),
        "costCentreId", string("The cost centre, from find_suppliers."),
        "description", string("What is being bought, in the person's words."),
        "amount", string("The price before tax, exactly as the person said it, such as 1200. Never work it out or take it from a record."),
        "currency", string("Optional: the three-letter currency they named. The workspace's own currency when empty."),
        "expectedOn", string("Optional: when it should arrive, as 2027-01-31."),
        "notes", string("Optional: anything else the person said for the approvers.")), "vendorId", "costCentreId", "description", "amount");
    return new Change("request_purchase_order", "Ask for a purchase order",
        "Propose a purchase order in the person's name. The cost centre's owner and, above the limits, finance approve it on their own screen.", schema) {
      @Override public List<BigDecimal> statedAmounts(Map<String, Object> in) { return List.of(amount(in)); }
      @Override public String warning() { return "It goes to the cost centre's owner and, above the limits, finance. Tax is added by the purchase order rules."; }

      @Override public void check(Map<String, Object> in) {
        business.vendorLabel(id(in, "vendorId"));
        business.costCentreLabel(id(in, "costCentreId"));
        required(in, "description", 500, "what is being bought");
        amount(in);
        currency(in);
        date(in, "expectedOn");
        String n = text(in, "notes");
        if (n != null && n.length() > 2000) throw ApiException.badRequest("too_long", "Keep the notes under 2,000 characters.");
      }

      @Override public Target target(Map<String, Object> in) {
        var labels = new LinkedHashMap<String, String>();
        labels.put("vendorId", business.vendorLabel(id(in, "vendorId")));
        labels.put("costCentreId", business.costCentreLabel(id(in, "costCentreId")));
        return new Target(null, "purchase orders", List.of(), labels);
      }

      @Override public Result change(Map<String, Object> in) {
        var made = business.requestOrder(id(in, "vendorId"), id(in, "costCentreId"), required(in, "description", 500, "what is being bought"), cents(amount(in)),
            currency(in), date(in, "expectedOn"), text(in, "notes"));
        return new Result(made.message(), made.link(), Map.of("kind", "purchase_order", "id", made.id().toString()));
      }
    };
  }

  @Bean
  AiTool draftInvoice(BusinessForAi business) {
    var schema = schema(props(
        "quoteId", string("An accepted quote, from find_invoiceable. Give this or contractId."),
        "contractId", string("A contract, from find_invoiceable. Give this or quoteId.")));
    return new Change("draft_invoice", "Draft a customer invoice",
        "Propose a draft invoice from an accepted quote or a contract. Its lines, tax and total are copied by the invoices service. It isn't issued or sent.", schema) {
      private UUID customer(Map<String, Object> in) {
        return business.invoiceCustomer(optionalId(in, "quoteId").orElse(null), optionalId(in, "contractId").orElse(null));
      }

      private UUID source(Map<String, Object> in) {
        return business.invoiceSourceCustomer(optionalId(in, "quoteId").orElse(null), optionalId(in, "contractId").orElse(null));
      }

      @Override public List<UUID> ownersOf(Map<String, Object> in) { return business.customerOwners(source(in)); }
      @Override public String scopeOf(Map<String, Object> in) { return "customer:" + source(in); }
      @Override public String warning() { return "A draft: the amounts come from the quote or contract. Check it, then issue it from its page."; }

      @Override public void check(Map<String, Object> in) {
        customer(in);
      }

      @Override public Target target(Map<String, Object> in) {
        UUID c = customer(in);
        UUID quote = optionalId(in, "quoteId").orElse(null);
        UUID contract = optionalId(in, "contractId").orElse(null);
        var labels = new LinkedHashMap<String, String>();
        labels.put(quote != null ? "quoteId" : "contractId", business.invoiceSourceLabel(quote, contract));
        return new Target("customer:" + c, "customer " + business.customerLabel(c), business.customerOwners(c), labels);
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        try {
          return business.canOpenCustomer(source(in), membershipId);
        } catch (ApiException e) {
          return false;
        }
      }

      @Override public Result change(Map<String, Object> in) {
        var made = business.draftInvoice(optionalId(in, "quoteId").orElse(null), optionalId(in, "contractId").orElse(null));
        return new Result(made.message(), made.link(), Map.of("kind", "crm_invoice", "id", made.id().toString()));
      }
    };
  }
}
