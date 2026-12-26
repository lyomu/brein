package com.companybrain.wiki;

import com.companybrain.ai.AiRequest;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Checks a person may use a wiki AI skill on a page and builds the model request. The check runs in
 * its own short transaction; the model is called afterwards with none open. Changing skills need the
 * edit right on an unlocked page; reading skills need only the right to open it. Page-wide skills
 * read the page text here on the server, so a person can't send text from a page they can't open.
 */
@Service
class WikiAi {
  static final int MAX_TEXT = 20_000;
  static final int MAX_INSTRUCTION = 1_000;
  static final int MAX_TOKENS = 4_000;

  private final JdbcClient jdbc;
  private final WikiAccess access;
  private final WikiExtras extras;
  private final boolean blockEnabled;

  WikiAi(JdbcClient jdbc, WikiAccess access, WikiExtras extras,
      @org.springframework.beans.factory.annotation.Value("${cb.wiki.ai-block-enabled:false}") boolean blockEnabled) {
    this.blockEnabled = blockEnabled;
    this.jdbc = jdbc;
    this.access = access;
    this.extras = extras;
  }

  @Transactional(readOnly = true)
  AiRequest prepare(UUID pageId, String skillName, boolean wholePage, String selection, String instruction) {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Page AI is for workspace members.");
    var skill = WikiAiSkills.parse(skillName);
    // The AI block is switched off until decision d-06; while off it doesn't exist.
    if (skill == WikiAiSkills.WRITE && !blockEnabled) throw ApiException.notFound("That AI skill doesn't exist.");
    access.require(pageId, me.membershipId(), skill.edits ? WikiAccess.EDITOR : WikiAccess.VIEWER, false);
    if (skill.edits) extras.requireUnlocked(pageId);

    String note = instruction == null ? "" : instruction.strip();
    if (note.length() > MAX_INSTRUCTION) {
      throw ApiException.badRequest("instruction_too_long", "Keep the instruction under " + MAX_INSTRUCTION + " characters.");
    }
    if (skill.needsInstruction() && note.isEmpty()) {
      throw ApiException.badRequest("instruction_missing", "Say what you want done.");
    }

    String text;
    if (skill == WikiAiSkills.WRITE) wholePage = true;
    if (wholePage) {
      text = jdbc.sql("select title || E'\\n\\n' || content_text from wiki_pages where id = ?").param(pageId)
          .query(String.class).optional().orElseThrow(() -> ApiException.notFound("That page doesn't exist."));
    } else {
      text = selection == null ? "" : selection.strip();
    }
    text = text.strip();
    if (text.isEmpty() && skill == WikiAiSkills.WRITE) text = "(The page is empty so far.)";
    if (text.isEmpty()) throw ApiException.badRequest("empty_text", wholePage ? "This page is empty." : "Select some text first.");
    if (skill == WikiAiSkills.WRITE && text.length() > MAX_TEXT) text = text.substring(text.length() - MAX_TEXT);
    if (text.length() > MAX_TEXT) {
      throw ApiException.badRequest("text_too_long", "That is too much text for AI at once (" + MAX_TEXT + " characters at most).");
    }

    var prompt = new StringBuilder("<text>\n").append(clean(text)).append("\n</text>");
    if (!note.isEmpty()) prompt.append("\n\nThe person's ").append(skill == WikiAiSkills.ASK ? "question" : "instruction").append(": ").append(note);
    return new AiRequest(skill.capability, skill.feature, skill.system(),
        java.util.List.of(com.companybrain.ai.AiMessage.user(prompt.toString())), java.util.List.of(), MAX_TOKENS, null);
  }

  /** Keeps the text from closing its own tag. */
  private static String clean(String text) {
    return text.replace("</text", "<\\/text");
  }
}
