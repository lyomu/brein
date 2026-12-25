package com.companybrain.mail;

import com.companybrain.shared.Nullable;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The forwarded part of a forward, added by the sender under the writer's own note (ADR 0037): a
 * "Forwarded message" header, then the original as it was formatted. Pictures that were inside the
 * original stay inside the forward, because the original's HTML keeps pointing at them by Content-ID.
 */
final class MailForward {
  private MailForward() {}

  /** Past this, the original's formatting is left out and only its text is forwarded. */
  static final int MAX_HTML_CHARS = 400_000;

  record Original(String fromAddr, String fromName, OffsetDateTime sentAt, String subject, List<String> to, List<String> cc, String text, @Nullable String html) {}

  record Block(String text, String html) {}

  private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("EEE, d MMM yyyy 'at' HH:mm 'UTC'", Locale.ENGLISH);

  static Block block(Original o) {
    String from = o.fromName().isBlank() ? o.fromAddr() : o.fromName() + " <" + o.fromAddr() + ">";
    var head = new java.util.ArrayList<String>(List.of(
        "---------- Forwarded message ---------",
        "From: " + from,
        "Date: " + DATE.format(o.sentAt().withOffsetSameInstant(ZoneOffset.UTC)),
        "Subject: " + o.subject(),
        "To: " + String.join(", ", o.to())));
    if (!o.cc().isEmpty()) head.add("Cc: " + String.join(", ", o.cc()));
    String text = String.join("\n", head) + "\n\n" + o.text().strip();
    String original = o.html() == null ? null : clean(o.html());
    if (original == null || original.isBlank() || original.length() > MAX_HTML_CHARS) original = textHtml(o.text());
    String html = "<br><div><p>" + head.stream().map(MailForward::escape).reduce((a, b) -> a + "<br>" + b).orElse("") + "</p>" + original + "</div>";
    return new Block(text, html);
  }

  private static final Pattern BODY = Pattern.compile("(?is)<body[^>]*>(.*)</body\\s*>");
  private static final Pattern CONTAINERS = Pattern.compile("(?is)<(script|style|iframe|object|embed|form|textarea|select|noscript|template|svg|math)\\b[^>]*>.*?</\\1\\s*>");
  private static final Pattern LEFTOVER = Pattern.compile("(?is)</?(script|style|iframe|frame|frameset|object|embed|applet|form|input|button|textarea|select|option|meta|link|base|head|html|body|title|noscript|template|svg|math)\\b[^>]*>");
  private static final Pattern HANDLERS = Pattern.compile("(?i)\\s+on[a-z]+\\s*=\\s*(\"[^\"]*\"|'[^']*'|[^\\s>]+)");
  private static final Pattern SCRIPT_URLS = Pattern.compile("(?i)\\b(href|src|action|background|formaction)\\s*=\\s*(\"\\s*(?:javascript|vbscript|data:text/html)[^\"]*\"|'\\s*(?:javascript|vbscript|data:text/html)[^']*'|(?:javascript|vbscript):[^\\s>]*)");

  /**
   * The original's body with the active parts taken out: scripts, frames, forms, event handlers and
   * script links. A light clean, since the person forwarding saw the original only through the
   * browser's full clean and the receiving mail programs clean mail again; it keeps the layout,
   * styles and pictures (inline by Content-ID, linked by address) as the sender made them.
   */
  static String clean(String html) {
    String s = html;
    var body = BODY.matcher(s);
    if (body.find()) s = body.group(1);
    s = CONTAINERS.matcher(s).replaceAll("");
    s = LEFTOVER.matcher(s).replaceAll("");
    s = HANDLERS.matcher(s).replaceAll("");
    s = SCRIPT_URLS.matcher(s).replaceAll("$1=\"#\"");
    return s.strip();
  }

  /** Whether the HTML shows the picture with this Content-ID, as written or with the @ escaped. */
  static boolean shows(@Nullable String html, @Nullable String contentId) {
    if (html == null || contentId == null || contentId.isBlank()) return false;
    String h = html.toLowerCase(Locale.ROOT);
    String id = contentId.toLowerCase(Locale.ROOT);
    return h.contains("cid:" + id) || h.contains("cid:" + id.replace("@", "%40"));
  }

  static String textHtml(String text) {
    return escape(text.strip()).replace("\n", "<br>");
  }

  static String escape(String s) {
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
  }
}
