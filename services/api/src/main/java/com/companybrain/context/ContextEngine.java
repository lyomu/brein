package com.companybrain.context;

import com.companybrain.access.Principal;
import com.companybrain.meetings.Transcripts;
import com.companybrain.memory.Memory;
import com.companybrain.search.Search;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import com.companybrain.work.Projects;
import com.companybrain.work.Tasks;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.stereotype.Service;

/**
 * Finds what the asker may read about a question, across wiki pages and people, company memory,
 * projects and tasks, and meeting transcripts they attended with everyone's consent. Each source is
 * asked through its own permission check, so nothing the asker cannot open is read here and nothing
 * unreadable can reach a prompt. Chat messages are deliberately not a source (decided in ADR 0027).
 * Items carry a "relation" line so the model sees how they connect: a task knows its project and what
 * blocks it, a memory knows where it came from.
 */
@Service
public class ContextEngine {
  /** At most this many items go into one prompt. */
  public static final int MAX_ITEMS = 10;
  private static final int PER_SEARCH = 5;
  private static final Set<String> STOP = Set.of("the", "and", "for", "are", "was", "were", "what", "who", "when", "where", "why", "how", "does", "did",
      "has", "have", "had", "this", "that", "these", "those", "with", "from", "about", "into", "our", "your", "their", "can", "could", "would", "should",
      "will", "its", "any", "all", "not", "but", "you", "tell", "show", "give", "please", "which", "there", "them", "they", "been", "being", "than", "then");

  /** One thing the model may be shown. {@code relation} says how it connects to other things, or is null. */
  public record Item(String type, String title, @Nullable String subtitle, String link, String text, @Nullable String relation) {}

  private final Search search;
  private final Memory memory;
  private final Projects projects;
  private final Tasks tasks;
  private final Transcripts transcripts;

  ContextEngine(Search search, Memory memory, Projects projects, Tasks tasks, Transcripts transcripts) {
    this.search = search;
    this.memory = memory;
    this.projects = projects;
    this.tasks = tasks;
    this.transcripts = transcripts;
  }

  /** The meaningful words of a question: letters and digits only, no filler, no duplicates. */
  public static List<String> words(String question) {
    Set<String> out = new LinkedHashSet<>();
    for (String w : question.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
      if (w.length() >= 3 && !STOP.contains(w)) out.add(w);
      if (out.size() == 8) break;
    }
    return List.copyOf(out);
  }

  /**
   * Gathers context for {@code asker}. Call outside any transaction: search may call an embedding
   * model first. The signed-in person must be the asker.
   */
  public List<Item> gather(Principal asker, String question) {
    var me = CurrentUser.require();
    if (!Principal.membership(me.membershipId()).equals(asker)) throw new IllegalStateException("Context is gathered for the signed-in person only.");
    var words = words(question);
    var items = new ArrayList<Item>();

    for (var p : search.passages(List.of(asker), question, PER_SEARCH)) {
      var r = p.result();
      items.add(new Item(r.type(), r.title(), r.subtitle(), r.link(), p.text(), null));
    }
    for (var m : memory.recallAny(words, 3)) {
      String from = m.source().label() != null ? " Written down from: " + m.source().label() + "." : "";
      items.add(new Item("memory", m.title(), "Company memory, " + m.kind(), "/knowledge/memory", m.body(),
          "Recorded by " + m.createdByName() + (m.scope().equals("team") && m.teamName() != null ? " for " + m.teamName() : "") + "." + from));
    }
    if (!words.isEmpty()) {
      projects.list(false).stream().filter(pr -> matches(words, pr.name() + " " + pr.description())).limit(2).forEach(pr ->
          items.add(new Item("project", pr.name(), pr.key() + ", " + pr.status(), "/work/projects/" + pr.id(),
              pr.description().isBlank() ? pr.name() : pr.description(),
              pr.doneCount() + " of " + pr.taskCount() + " tasks done, owned by " + pr.ownerName() + ".")));
    }
    for (var t : tasks.relevant(words, 3)) {
      String due = t.dueDate() == null ? "" : ", due " + t.dueDate();
      String who = t.assigneeName() == null ? "unassigned" : "assigned to " + t.assigneeName();
      items.add(new Item("task", t.key() + " " + t.title(), t.statusName() + due, "/work/projects/" + t.projectId(),
          t.description().isBlank() ? t.title() : t.description(),
          "In project " + t.projectName() + "; " + who + (t.blockedByCount() > 0 ? "; blocked by " + t.blockedByCount() + " task(s)" : "") + "."));
    }
    for (var h : transcripts.relevant(words, 2)) {
      items.add(new Item("meeting", h.title(), "Meeting transcript", "/calendar", h.text(), "Everyone in the meeting agreed to this transcript."));
    }
    return items.size() > MAX_ITEMS ? List.copyOf(items.subList(0, MAX_ITEMS)) : List.copyOf(items);
  }

  private static boolean matches(List<String> words, String text) {
    String lower = text.toLowerCase(Locale.ROOT);
    return words.stream().anyMatch(lower::contains);
  }
}
