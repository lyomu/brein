package com.companybrain.orchestrator;

import com.companybrain.business.BusinessForAi;
import com.companybrain.operations.OperationsForAi;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.wiki.WikiForAi;
import com.companybrain.work.WorkForAi;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The record open on the page where someone asks the AI (AA-3). The page only says which record it
 * shows; this works out, as the signed-in person, whether they can open it and which changes they could
 * make there by hand. A record they can't open reads exactly like one that doesn't exist.
 */
@Service
@Transactional(readOnly = true)
public class PageContexts {
  /** Something to start from: {@code prompt} fills the request box, and the person finishes it. */
  public record Suggestion(String tool, String label, String prompt) {}

  /**
   * @param line what the AI is told about the open record: its kind, name and id, never its text
   */
  public record Context(String kind, String id, String title, String line, List<Suggestion> suggestions) {}

  public static final List<String> KINDS = List.of("project", "task", "customer", "contract", "quote", "page");

  private final WorkForAi work;
  private final BusinessForAi business;
  private final WikiForAi wiki;
  private final OperationsForAi ops;

  PageContexts(WorkForAi work, BusinessForAi business, WikiForAi wiki, OperationsForAi ops) {
    this.work = work;
    this.business = business;
    this.wiki = wiki;
    this.ops = ops;
  }

  private static ApiException notFound() {
    return ApiException.notFound("That page has nothing to ask about, or you can't open it.");
  }

  private static UUID uuid(String id) {
    try {
      return UUID.fromString(id.strip());
    } catch (IllegalArgumentException e) {
      throw notFound();
    }
  }

  private static boolean can(Runnable check) {
    try {
      check.run();
      return true;
    } catch (ApiException e) {
      return false;
    }
  }

  /** What works anywhere, for a member: their own leave, claims and requests. */
  public List<Suggestion> anywhere() {
    var out = new ArrayList<Suggestion>();
    if (can(ops::requireMember)) {
      out.add(new Suggestion("request_leave", "Ask for leave", "Book leave from "));
      out.add(new Suggestion("claim_expense", "Claim an expense", "Claim "));
      out.add(new Suggestion("submit_request", "Send a service request", "Raise a request: "));
    }
    out.add(new Suggestion("create_event", "Add an event", "Add an event "));
    return out;
  }

  /** The open record, checked as the signed-in person; not found when they can't open it. */
  public Context resolve(String kind, String id) {
    CurrentUser.require();
    if (kind == null || id == null || id.isBlank() || id.length() > 80) throw notFound();
    var out = new ArrayList<Suggestion>();
    try {
      switch (kind) {
        case "project" -> {
          UUID p = uuid(id);
          String label = work.projectLabel(p).orElseThrow(PageContexts::notFound);
          if (work.canCreateTask(p)) out.add(new Suggestion("create_task", "Add a task here", "Add a task to " + label + ": "));
          return new Context(kind, id, label, "The person has the project " + label + " open, id " + p + ".", out);
        }
        case "task" -> {
          UUID t = work.taskByKey(id).orElseThrow(PageContexts::notFound);
          String label = work.taskLabel(t).orElseThrow(PageContexts::notFound);
          UUID p = work.projectOf(t);
          if (work.canComment(t)) out.add(new Suggestion("comment_on_task", "Comment on this task", "Comment on " + id.toUpperCase(java.util.Locale.ROOT) + ": "));
          if (work.canCreateTask(p)) out.add(new Suggestion("create_task", "Add a follow-up task", "Add a follow-up task to " + id.toUpperCase(java.util.Locale.ROOT) + ": "));
          return new Context(kind, id, label, "The person has the task " + label + " open, id " + t + ", in the project with id " + p + ".", out);
        }
        case "customer" -> {
          UUID c = uuid(id);
          business.requireCrm();
          String label = business.customerLabel(c);
          if (can(() -> business.requireCanWrite(c))) {
            out.add(new Suggestion("add_contact", "Add a contact", "Add a contact to " + label + ": "));
            out.add(new Suggestion("log_activity", "Log a call or meeting", "Log a call with " + label + ": "));
            out.add(new Suggestion("create_client_document", "Make a document", "Make a document for " + label + " from the template "));
          }
          return new Context(kind, id, label, "The person has the customer " + label + " open, id " + c + ".", out);
        }
        case "contract" -> {
          UUID k = uuid(id);
          business.requireCrm();
          UUID c = business.invoiceSourceCustomer(null, k);
          String label = business.invoiceSourceLabel(null, k);
          if (can(() -> business.invoiceCustomer(null, k))) out.add(new Suggestion("draft_invoice", "Draft an invoice", "Draft an invoice for this contract"));
          return new Context(kind, id, label, "The person has " + label + " open, contract id " + k + ", for the customer with id " + c + ".", out);
        }
        case "quote" -> {
          UUID q = uuid(id);
          business.requireCrm();
          UUID c = business.invoiceSourceCustomer(q, null);
          String label = business.invoiceSourceLabel(q, null);
          if (can(() -> business.invoiceCustomer(q, null))) out.add(new Suggestion("draft_invoice", "Draft an invoice", "Draft an invoice for this quote"));
          return new Context(kind, id, label, "The person has " + label + " open, quote id " + q + ", for the customer with id " + c + ".", out);
        }
        case "page" -> {
          UUID pg = uuid(id);
          String label = wiki.label(pg);
          if (can(() -> wiki.requireCanAdd(pg))) out.add(new Suggestion("create_page", "Add a page under this one", "Add a page under " + label + " about "));
          return new Context(kind, id, label, "The person has the Knowledge page \"" + label + "\" open, id " + pg + ".", out);
        }
        default -> throw notFound();
      }
    } catch (ApiException e) {
      // Not allowed and not there read the same, so a page can't be used to learn what exists.
      throw notFound();
    }
  }

  /** For a request sent from a page: the record checked again, never trusted from the page. */
  public @Nullable Context optional(@Nullable String kind, @Nullable String id) {
    if (kind == null || kind.isBlank()) return null;
    return resolve(kind, id);
  }
}
