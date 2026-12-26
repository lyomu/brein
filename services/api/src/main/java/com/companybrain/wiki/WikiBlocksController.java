package com.companybrain.wiki;

import com.companybrain.chat.ChatPreviews;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Blocks that reach beyond a page's text (ADR 0046): synced blocks, mention access, bookmarks, and which extras are on. */
@RestController
@RequestMapping("/api/v1/wiki")
class WikiBlocksController {
  private final WikiBlocks blocks;
  private final ObjectProvider<ChatPreviews> previews;
  private final boolean aiBlockEnabled;

  WikiBlocksController(WikiBlocks blocks, ObjectProvider<ChatPreviews> previews,
      @Value("${cb.wiki.ai-block-enabled:false}") boolean aiBlockEnabled) {
    this.blocks = blocks;
    this.previews = previews;
    this.aiBlockEnabled = aiBlockEnabled;
  }

  /** Which optional parts of the page editor are switched on. */
  public record WikiFeatures(boolean aiBlock) {}

  @GetMapping("/features")
  WikiFeatures features() {
    CurrentUser.require();
    return new WikiFeatures(aiBlockEnabled);
  }

  @GetMapping("/pages/{id}/blocks/{blockId}")
  WikiBlocks.WikiBlock block(@PathVariable UUID id, @PathVariable String blockId) {
    return blocks.block(id, blockId);
  }

  @GetMapping("/pages/{id}/access-check")
  List<WikiBlocks.WikiAccessCheck> accessCheck(@PathVariable UUID id, @RequestParam("membership") List<UUID> membershipIds) {
    return blocks.accessCheck(id, membershipIds);
  }

  public record WikiLinkPreviewRequest(@NotBlank @Size(max = 2000) String url) {}

  /** A bookmark's card: the page's title and description, or just the address when it has none. */
  public record WikiLinkPreview(String url, String title, String description, String siteName) {}

  @PostMapping("/link-preview")
  WikiLinkPreview linkPreview(@Valid @RequestBody WikiLinkPreviewRequest body) {
    var me = CurrentUser.require();
    if (!me.isTenantUser()) throw ApiException.forbidden("Bookmarks are for workspace members.");
    String url = body.url().strip();
    String host;
    try {
      var uri = URI.create(url);
      String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(java.util.Locale.ROOT);
      if (uri.getHost() == null || !scheme.equals("https") && !scheme.equals("http")) throw new IllegalArgumentException();
      host = uri.getHost().replaceFirst("^www\\.", "");
    } catch (IllegalArgumentException e) {
      throw ApiException.badRequest("bad_url", "That isn't a web address.");
    }
    var chat = previews.getIfAvailable();
    var found = chat == null ? null : chat.lookup(url);
    return found == null
        ? new WikiLinkPreview(url, host, "", host)
        : new WikiLinkPreview(url, found.title(), found.description(), found.siteName().isBlank() ? host : found.siteName());
  }
}
