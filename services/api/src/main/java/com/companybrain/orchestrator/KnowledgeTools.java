package com.companybrain.orchestrator;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.business.BusinessForAi;
import com.companybrain.meetings.Decisions;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.wiki.WikiForAi;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Clients and knowledge for AI actions (AA-1, ADR 0054): contacts, customer history, draft quotes,
 * Knowledge pages and decisions. Each change calls the same service as the screen, as the person who
 * asked, after they and the record's owner approve. Quotes use catalogue products and prices only;
 * every amount is worked out by the quotes service, never by the AI.
 */
@Configuration
class KnowledgeTools {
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

  /** A change whose card names a record and whose owners approve second. */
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
  AiTool findCustomers(BusinessForAi business) {
    return lookup("find_customers", "Find customers by name, if the signed-in person works with client records. Returns each one's id and owner.",
        schema(Map.of("words", string("Part of the customer's name. Empty lists the first ten."))),
        in -> business.findCustomers(in.get("words") == null ? "" : String.valueOf(in.get("words"))));
  }

  @Bean
  AiTool customerDetails(BusinessForAi business) {
    return lookup("customer_details", "Read one customer's contacts and open deals, with their ids.",
        schema(Map.of("customerId", string("The customer id, from find_customers.")), "customerId"),
        in -> business.customerDetails(id(in, "customerId")));
  }

  @Bean
  AiTool findProducts(BusinessForAi business) {
    return lookup("find_products", "Find products in the company's catalogue, by name or code. Returns each one's id. Prices come from the catalogue, never from you.",
        schema(Map.of("words", string("Part of the product's name or code. Empty lists the first fifteen."))),
        in -> business.findProducts(in.get("words") == null ? "" : String.valueOf(in.get("words"))));
  }

  @Bean
  AiTool findDocumentTemplates(BusinessForAi business) {
    return lookup("find_document_templates", "List the company's document templates, such as service agreements or proposals, with the fields each one asks for and their ids.",
        schema(Map.of()), in -> {
          business.requireCrm();
          return business.findDocumentTemplates();
        });
  }

  @Bean
  AiTool findPages(WikiForAi wiki) {
    return lookup("find_pages", "Find Knowledge pages the signed-in person can open, by words in the title. Returns each page's id.",
        schema(Map.of("words", string("Words from the page's title."))), in -> wiki.findPages(String.valueOf(in.getOrDefault("words", ""))));
  }

  // ---- Clients ----------------------------------------------------------------------------------

  @Bean
  AiTool addContact(BusinessForAi business) {
    var schema = schema(props(
        "customerId", string("The customer, from find_customers."),
        "name", string("The contact's name."),
        "email", string("Email address, optional."),
        "phone", string("Phone number, optional."),
        "jobTitle", string("Job title, optional.")), "customerId", "name");
    return new Change("add_contact", "Add a contact", "Propose adding a contact person to a customer. Only details the person gave you.", schema) {
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return business.customerOwners(id(in, "customerId")); }
      @Override public String scopeOf(Map<String, Object> in) { return "customer:" + id(in, "customerId"); }

      @Override public void check(Map<String, Object> in) {
        business.requireCrm();
        business.requireCanWrite(id(in, "customerId"));
        required(in, "name", 120, "the contact's name");
      }

      @Override public Target target(Map<String, Object> in) {
        UUID c = id(in, "customerId");
        String label = business.customerLabel(c);
        return new Target("customer:" + c, "customer " + label, business.customerOwners(c), Map.of("customerId", label));
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return business.canOpenCustomer(id(in, "customerId"), membershipId);
      }

      @Override public Result change(Map<String, Object> in) {
        UUID c = id(in, "customerId");
        var made = business.addContact(c, required(in, "name", 120, "the contact's name"), text(in, "email"), text(in, "phone"), text(in, "jobTitle"));
        return new Result(made.message(), made.link(), Map.of("kind", "contact", "id", c + ":" + made.id()));
      }
    };
  }

  @Bean
  AiTool logActivity(BusinessForAi business) {
    var schema = schema(props(
        "customerId", string("The customer, from find_customers."),
        "kind", string("What it was: note, call, meeting or email."),
        "contactId", string("The contact it was with, from customer_details, optional."),
        "body", string("What happened.")), "customerId", "kind", "body");
    return new Change("log_activity", "Add to a customer's history", "Propose adding a note, call, meeting or email that already happened to a customer's history.",
        schema) {
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return business.customerOwners(id(in, "customerId")); }
      @Override public String scopeOf(Map<String, Object> in) { return "customer:" + id(in, "customerId"); }

      @Override public void check(Map<String, Object> in) {
        business.requireCrm();
        UUID c = id(in, "customerId");
        business.requireCanWrite(c);
        if (!List.of("note", "call", "meeting", "email").contains(String.valueOf(in.get("kind")))) {
          throw ApiException.badRequest("bad_kind", "Choose a note, call, meeting or email.");
        }
        required(in, "body", 5_000, "what happened");
        optionalId(in, "contactId").ifPresent(k -> business.contactLabel(c, k));
      }

      @Override public Target target(Map<String, Object> in) {
        UUID c = id(in, "customerId");
        String label = business.customerLabel(c);
        var labels = new LinkedHashMap<String, String>();
        labels.put("customerId", label);
        optionalId(in, "contactId").ifPresent(k -> labels.put("contactId", business.contactLabel(c, k)));
        return new Target("customer:" + c, "customer " + label, business.customerOwners(c), labels);
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return business.canOpenCustomer(id(in, "customerId"), membershipId);
      }

      @Override public Result change(Map<String, Object> in) {
        UUID c = id(in, "customerId");
        var made = business.logActivity(c, String.valueOf(in.get("kind")), required(in, "body", 5_000, "what happened"), optionalId(in, "contactId").orElse(null), null);
        return new Result(made.message(), made.link(), Map.of("kind", "customer_history", "id", c + ":" + made.id()));
      }
    };
  }

  private static final Pattern ITEM = Pattern.compile(
      "([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\s*(?:[x×*:]\\s*)?(\\d+(?:\\.\\d+)?)?");

  /** "<product id> x 3, <product id> x 1" into catalogue items; a missing quantity is one. */
  static List<BusinessForAi.Item> items(@Nullable Object in) {
    var out = new ArrayList<BusinessForAi.Item>();
    if (in == null) return out;
    var m = ITEM.matcher(in instanceof List<?> l ? String.join(",", l.stream().map(String::valueOf).toList()) : String.valueOf(in));
    while (m.find()) {
      var quantity = m.group(2) == null ? BigDecimal.ONE : new BigDecimal(m.group(2));
      if (quantity.signum() <= 0 || quantity.compareTo(BigDecimal.valueOf(1_000_000)) > 0) throw ApiException.badRequest("bad_quantity", "Give each product a quantity above zero.");
      out.add(new BusinessForAi.Item(UUID.fromString(m.group(1)), quantity));
    }
    if (out.size() > 50) throw ApiException.badRequest("too_many_lines", "A quote can have up to 50 lines here.");
    return out;
  }

  @Bean
  AiTool createQuote(BusinessForAi business) {
    var schema = schema(props(
        "opportunityId", string("The open deal, from customer_details."),
        "title", string("The quote's title, optional; the deal's name when empty."),
        "productIds", string("Products and how many: each product id from find_products with its quantity, such as <id> x 3, separated by commas.")),
        "opportunityId", "productIds");
    return new Change("create_quote", "Create a draft quote",
        "Propose a draft quote on an open deal, with catalogue products and quantities. It isn't sent. Never give prices: they come from the catalogue.", schema) {
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return business.customerOwners(business.customerOfDeal(id(in, "opportunityId"))); }
      @Override public String scopeOf(Map<String, Object> in) { return "customer:" + business.customerOfDeal(id(in, "opportunityId")); }
      @Override public String warning() { return "A draft: amounts and tax come from the catalogue. Check them before you send it."; }

      @Override public void check(Map<String, Object> in) {
        business.requireCanQuote(id(in, "opportunityId"));
        var list = items(in.get("productIds"));
        if (list.isEmpty()) throw ApiException.badRequest("no_lines", "Choose at least one product from the catalogue.");
        business.itemsLabel(list);
        String title = text(in, "title");
        if (title != null && title.length() > 200) throw ApiException.badRequest("bad_title", "Keep the title under 200 characters.");
      }

      @Override public Target target(Map<String, Object> in) {
        UUID deal = id(in, "opportunityId");
        String label = business.requireCanQuote(deal);
        UUID customer = business.customerOfDeal(deal);
        var labels = new LinkedHashMap<String, String>();
        labels.put("opportunityId", label);
        labels.put("productIds", business.itemsLabel(items(in.get("productIds"))));
        return new Target("customer:" + customer, "customer " + business.customerLabel(customer), business.customerOwners(customer), labels);
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return business.canOpenCustomer(business.customerOfDeal(id(in, "opportunityId")), membershipId);
      }

      @Override public Result change(Map<String, Object> in) {
        var made = business.createQuote(id(in, "opportunityId"), text(in, "title"), items(in.get("productIds")));
        return new Result(made.message(), made.link(), Map.of("kind", "quote", "id", made.id().toString()));
      }
    };
  }

  /** "name: value" lines; a value can't hold {{ }}, so nothing given can add fields of its own. */
  static Map<String, String> fieldLines(@Nullable Object v) {
    var out = new LinkedHashMap<String, String>();
    if (v == null) return out;
    for (String line : String.valueOf(v).split("\\R")) {
      int i = line.indexOf(':');
      if (i <= 0) continue;
      String key = line.substring(0, i).strip();
      String value = line.substring(i + 1).strip();
      if (!key.isEmpty() && !value.isEmpty()) out.put(key, value);
    }
    if (out.size() > 60) throw ApiException.badRequest("too_many", "Give at most 60 fields.");
    return out;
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

  private static @Nullable com.companybrain.business.ClientDocuments.Targets targets(Map<String, Object> in) {
    return BusinessForAi.targets(text(in, "firstResponse"), text(in, "resolution"), text(in, "supportHours"), text(in, "timeZone"), date(in, "startsOn"),
        date(in, "endsOn"));
  }

  @Bean
  AiTool createClientDocument(BusinessForAi business) {
    var schema = schema(props(
        "customerId", string("The client, from find_customers."),
        "templateId", string("The company's template, from find_document_templates. Never write a document without one."),
        "title", string("The document's title, optional; the template's name and the client's when empty."),
        "fields", string("The template's fields the person gave you, one per line as name: value. Leave out anything they didn't say: it is marked to be confirmed."),
        "firstResponse", string("Only for a template that sets response targets: the first response time the person gave, such as 4 hours."),
        "resolution", string("Optional: the resolution time the person gave, such as 3 days."),
        "supportHours", string("The support hours the person gave, such as Mon-Fri 08:00-17:00 or 24/7."),
        "timeZone", string("The support hours' time zone, such as Africa/Nairobi."),
        "startsOn", string("When the targets start, as 2027-01-31."),
        "endsOn", string("Optional: when they end, as 2027-12-31.")),
        "customerId", "templateId");
    return new Change("create_client_document", "Create a client document",
        "Propose a document for a client from one of the company's templates, with a draft contract and response targets when the template has them. "
            + "The wording is the company's; fill only the fields the person gave you. It isn't sent.", schema) {
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return business.customerOwners(id(in, "customerId")); }
      @Override public String scopeOf(Map<String, Object> in) { return "customer:" + id(in, "customerId"); }
      @Override public String warning() {
        return "Anything marked \"to be confirmed\" was not given. Response targets start only when someone marks the contract active.";
      }

      private com.companybrain.business.ClientDocuments.Draft draft(Map<String, Object> in) {
        String title = text(in, "title");
        if (title != null && title.length() > 160) throw ApiException.badRequest("bad_title", "Keep the title under 160 characters.");
        return business.documentPreview(id(in, "customerId"), id(in, "templateId"), title, fieldLines(in.get("fields")), targets(in));
      }

      @Override public void check(Map<String, Object> in) {
        business.requireCrm();
        draft(in);
      }

      @Override public Target target(Map<String, Object> in) {
        UUID customer = id(in, "customerId");
        business.requireCrm();
        var labels = new LinkedHashMap<String, String>();
        labels.put("customerId", business.customerLabel(customer));
        labels.put("templateId", business.templateLabel(id(in, "templateId")));
        return new Target("customer:" + customer, "customer " + business.customerLabel(customer), business.customerOwners(customer), labels);
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return business.canOpenCustomer(id(in, "customerId"), membershipId);
      }

      @Override public String preview(Map<String, Object> in) {
        var d = draft(in);
        return d.title() + "\n\n" + d.body();
      }

      @Override public Result change(Map<String, Object> in) {
        var made = business.createDocument(id(in, "customerId"), id(in, "templateId"), text(in, "title"), fieldLines(in.get("fields")), targets(in));
        return new Result(made.message(), made.link(), Map.of("kind", "client_document", "id", made.id().toString()));
      }
    };
  }

  // ---- Knowledge --------------------------------------------------------------------------------

  @Bean
  AiTool createPage(WikiForAi wiki) {
    var schema = schema(props(
        "parentId", string("The page to put it under, from find_pages. Leave empty for the top of Knowledge."),
        "title", string("The page title."),
        "body", string("The page's text, in Markdown.")), "title", "body");
    return new Change("create_page", "Create a Knowledge page",
        "Propose a new Knowledge page, saved as the person's draft until they publish it. Write only what the person asked for or gave you.", schema) {
      @Override public List<UUID> ownersOf(Map<String, Object> in) { return optionalId(in, "parentId").map(wiki::owners).orElse(List.of()); }
      @Override public @Nullable String scopeOf(Map<String, Object> in) { return optionalId(in, "parentId").map(p -> "page:" + p).orElse(null); }
      @Override public String warning() { return "It's saved as your draft. Only you see it until you publish it."; }

      @Override public void check(Map<String, Object> in) {
        wiki.requireCanAdd(optionalId(in, "parentId").orElse(null));
        required(in, "title", 300, "the title");
        required(in, "body", 20_000, "the page's text");
      }

      @Override public Target target(Map<String, Object> in) {
        var parent = optionalId(in, "parentId");
        if (parent.isEmpty()) return new Target(null, "Knowledge", List.of(), Map.of());
        String label = wiki.label(parent.get());
        return new Target("page:" + parent.get(), "page " + label, wiki.owners(parent.get()), Map.of("parentId", label));
      }

      @Override public boolean visibleTo(Map<String, Object> in, UUID membershipId) {
        return wiki.canOpen(optionalId(in, "parentId").orElse(null), membershipId);
      }

      @Override public Result change(Map<String, Object> in) {
        var made = wiki.createDraft(optionalId(in, "parentId").orElse(null), required(in, "title", 300, "the title"), required(in, "body", 20_000, "the page's text"));
        return new Result("Draft page created", made.link(), Map.of("kind", "page", "id", made.id().toString()));
      }
    };
  }

  @Bean
  AiTool recordDecision(Decisions decisions, PermissionService permissions) {
    var schema = schema(props(
        "title", string("What was decided."),
        "rationale", string("Why, optional."),
        "status", string("decided, or proposed when it isn't settled yet.")), "title");
    return new Change("record_decision", "Record a decision",
        "Propose adding a decision the person or their team made to the decision register. Never decide anything yourself.", schema) {
      @Override public void check(Map<String, Object> in) {
        var me = CurrentUser.require();
        if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.MEMBERS_VIEW)) {
          throw ApiException.forbidden("The decision register is for members of the workspace.");
        }
        required(in, "title", 300, "what was decided");
        String status = text(in, "status");
        if (status != null && !List.of("decided", "proposed").contains(status)) throw ApiException.badRequest("bad_status", "A decision is decided or proposed.");
        String why = text(in, "rationale");
        if (why != null && why.length() > 5_000) throw ApiException.badRequest("too_long", "Keep the reason under 5,000 characters.");
      }

      @Override public Target target(Map<String, Object> in) {
        return new Target(null, "the decision register", List.of(), Map.of());
      }

      @Override public Result change(Map<String, Object> in) {
        var d = decisions.create(required(in, "title", 300, "what was decided"), text(in, "rationale"), text(in, "status"), null, null, null, null);
        return new Result("Recorded: " + d.title(), "/knowledge/decisions", null);
      }
    };
  }
}
