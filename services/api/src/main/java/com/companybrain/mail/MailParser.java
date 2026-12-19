package com.companybrain.mail;

import com.companybrain.shared.Nullable;
import jakarta.mail.BodyPart;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeUtility;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/** Turns one IMAP message into plain values the rest of the module can store. Never throws on odd mail: it keeps what it can read. */
final class MailParser {
  private MailParser() {}

  record Attachment(String fileName, String contentType, byte[] bytes, @Nullable String contentId) {}

  record Parsed(@Nullable String messageId, @Nullable String inReplyTo, List<String> refs, String fromAddr, String fromName, List<String> to,
      List<String> cc, String subject, Instant sentAt, String body, boolean hasHtml, @Nullable String html, List<Attachment> attachments, byte[] raw) {
    String snippet() {
      String flat = body.replaceAll("\\s+", " ").strip();
      return flat.length() > 200 ? flat.substring(0, 200) : flat;
    }
  }

  static final int MAX_HTML = 500_000;
  static final int MAX_RAW = 25 * 1024 * 1024;
  static final int MAX_ATTACHMENT = 10 * 1024 * 1024;

  static Parsed parse(MimeMessage m) throws MessagingException, IOException {
    String from = "", fromName = "";
    var f = m.getFrom();
    if (f != null && f.length > 0 && f[0] instanceof InternetAddress ia) {
      from = ia.getAddress() == null ? "" : ia.getAddress().toLowerCase(Locale.ROOT);
      fromName = ia.getPersonal() == null ? "" : ia.getPersonal();
    }
    String subject = m.getSubject() == null ? "" : m.getSubject();
    Date d = m.getSentDate() != null ? m.getSentDate() : m.getReceivedDate();
    var text = new StringBuilder();
    var html = new StringBuilder();
    var atts = new ArrayList<Attachment>();
    walk(m, text, html, atts);
    String body = text.length() > 0 ? text.toString() : stripTags(html.toString());
    var raw = new ByteArrayOutputStream();
    m.writeTo(raw);
    byte[] rawBytes = raw.size() > MAX_RAW ? new byte[0] : raw.toByteArray();
    String refsHeader = m.getHeader("References", " ");
    var refs = new ArrayList<String>();
    if (refsHeader != null) for (String r : refsHeader.split("\\s+")) if (r.startsWith("<")) refs.add(r);
    String irt = m.getHeader("In-Reply-To", " ");
    return new Parsed(m.getMessageID(), irt == null || irt.isBlank() ? null : irt.strip(), refs, from, fromName, addresses(m, Message.RecipientType.TO),
        addresses(m, Message.RecipientType.CC), subject, d == null ? Instant.now() : d.toInstant(), body.length() > 200_000 ? body.substring(0, 200_000) : body,
        html.length() > 0, html.length() == 0 ? null : (html.length() > MAX_HTML ? html.substring(0, MAX_HTML) : html.toString()), atts, rawBytes);
  }

  private static List<String> addresses(MimeMessage m, Message.RecipientType type) throws MessagingException {
    var a = m.getRecipients(type);
    if (a == null) return List.of();
    return Arrays.stream(a).map(x -> x instanceof InternetAddress ia && ia.getAddress() != null ? ia.getAddress().toLowerCase(Locale.ROOT) : x.toString()).toList();
  }

  private static void walk(Part p, StringBuilder text, StringBuilder html, List<Attachment> atts) throws MessagingException, IOException {
    if (p.isMimeType("multipart/*")) {
      Multipart mp = (Multipart) p.getContent();
      for (int i = 0; i < mp.getCount(); i++) {
        BodyPart bp = mp.getBodyPart(i);
        walk(bp, text, html, atts);
      }
      return;
    }
    String disposition = p.getDisposition();
    String name = p.getFileName() == null ? null : MimeUtility.decodeText(p.getFileName());
    boolean attachment = Part.ATTACHMENT.equalsIgnoreCase(disposition) || name != null;
    if (!attachment && p.isMimeType("text/plain")) {
      text.append(String.valueOf(p.getContent()));
    } else if (!attachment && p.isMimeType("text/html")) {
      html.append(String.valueOf(p.getContent()));
    } else if (attachment || p.isMimeType("image/*")) {
      byte[] bytes;
      try (var in = p.getInputStream()) {
        bytes = in.readNBytes(MAX_ATTACHMENT + 1);
      }
      String cid = null;
      if (p instanceof jakarta.mail.internet.MimePart mp) {
        cid = mp.getContentID();
        if (cid != null) cid = cid.replaceAll("^<|>$", "");
      }
      String ct = p.getContentType() == null ? "application/octet-stream" : p.getContentType().split(";")[0].strip().toLowerCase(Locale.ROOT);
      atts.add(new Attachment(name == null ? "attachment" : name, ct, bytes.length > MAX_ATTACHMENT ? new byte[0] : bytes, cid));
    }
  }

  static String stripTags(String html) {
    return html.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ").replaceAll("(?s)<[^>]+>", " ").replace("&nbsp;", " ").replace("&amp;", "&")
        .replace("&lt;", "<").replace("&gt;", ">").replaceAll("[ \\t]+", " ").strip();
  }

  /** "Re: Fwd: Plan" becomes "Plan", lower-cased, for matching threads that lost their headers. */
  static String normaliseSubject(String s) {
    String t = s.strip();
    String prev;
    do {
      prev = t;
      t = t.replaceFirst("(?i)^(re|fw|fwd|aw|sv)\\s*:\\s*", "").strip();
    } while (!t.equals(prev));
    return t;
  }
}
