package com.companybrain.wiki;

import com.companybrain.realtime.ChatTokens;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The wiki API. Every call checks the signed-in person's access to the page first. */
@RestController
@RequestMapping("/api/v1/wiki")
class WikiController {
  private final WikiPages pages;
  private final WikiDocuments documents;
  private final WikiSharing sharing;
  private final WikiComments comments;
  private final ChatTokens tokens;
  private final WikiExtras extras;

  WikiController(WikiPages pages, WikiDocuments documents, WikiSharing sharing, WikiComments comments, ChatTokens tokens,
      WikiExtras extras) {
    this.extras = extras;
    this.pages = pages;
    this.documents = documents;
    this.sharing = sharing;
    this.comments = comments;
    this.tokens = tokens;
  }

  record WikiCreatePage(@Nullable UUID parentId, @Nullable @Size(max = 300) String title, @Nullable Boolean draft) {}

  record WikiRenamePage(@NotNull @Size(max = 300) String title) {}

  record WikiMovePage(@Nullable UUID parentId, @Nullable Double position) {}

  record WikiAppendUpdate(@NotBlank String update) {}

  record WikiAppended(long seq) {}

  record WikiSnapshot(@NotBlank String state, long upToSeq, @NotBlank String content, @NotNull String text) {}

  record WikiSnapshotted(long stateSeq) {}

  record WikiUpdateSharing(@NotBlank String workspaceAccess, @NotNull List<WikiSharing.WikiGrantRequest> grants,
      boolean includeSubpages) {}

  record WikiAddComment(@NotBlank @Size(max = 4000) String body, @Nullable @Size(max = 500) String quote,
      @Nullable UUID parentId) {}

  record WikiSetNotify(@NotBlank String mode) {}

  record WikiPageToken(String token, String topic, boolean canEdit, int expiresIn) {}

  @GetMapping("/pages")
  List<WikiPages.WikiPageNode> tree() {
    return pages.tree();
  }

  @GetMapping("/trash")
  List<WikiPages.WikiPageNode> trash() {
    return pages.trash();
  }

  @PostMapping("/pages")
  @ResponseStatus(HttpStatus.CREATED)
  WikiPages.WikiPageNode create(@Valid @RequestBody WikiCreatePage req) {
    return pages.create(req.parentId(), req.title(), Boolean.TRUE.equals(req.draft()));
  }

  @PostMapping("/pages/{id}/publish")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void publish(@PathVariable UUID id) {
    pages.publish(id);
  }

  @PostMapping("/pages/{id}/unpublish")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unpublish(@PathVariable UUID id) {
    pages.unpublish(id);
  }

  @GetMapping("/pages/{id}")
  WikiPages.WikiPage get(@PathVariable UUID id) {
    return pages.get(id);
  }

  @PutMapping("/pages/{id}/title")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void rename(@PathVariable UUID id, @Valid @RequestBody WikiRenamePage req) {
    pages.rename(id, req.title());
  }

  @PostMapping("/pages/{id}/move")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void move(@PathVariable UUID id, @RequestBody WikiMovePage req) {
    pages.move(id, req.parentId(), req.position());
  }

  @DeleteMapping("/pages/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void archive(@PathVariable UUID id) {
    pages.archive(id);
  }

  @PostMapping("/pages/{id}/restore")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void restore(@PathVariable UUID id) {
    pages.restore(id);
  }

  @PostMapping("/pages/{id}/updates")
  WikiAppended append(@PathVariable UUID id, @Valid @RequestBody WikiAppendUpdate req) {
    return new WikiAppended(documents.append(id, req.update()));
  }

  @GetMapping("/pages/{id}/updates")
  List<WikiPages.WikiUpdate> since(@PathVariable UUID id, @RequestParam long after) {
    return documents.since(id, after);
  }

  @PostMapping("/pages/{id}/snapshot")
  WikiSnapshotted snapshot(@PathVariable UUID id, @Valid @RequestBody WikiSnapshot req) {
    return new WikiSnapshotted(documents.snapshot(id, req.state(), req.upToSeq(), req.content(), req.text()));
  }

  @GetMapping("/pages/{id}/versions")
  List<WikiDocuments.WikiVersionSummary> versions(@PathVariable UUID id) {
    return documents.versions(id);
  }

  @PostMapping("/pages/{id}/versions")
  @ResponseStatus(HttpStatus.CREATED)
  WikiDocuments.WikiVersionSummary saveVersion(@PathVariable UUID id) {
    return documents.saveVersion(id);
  }

  @GetMapping("/pages/{id}/versions/{versionId}")
  WikiDocuments.WikiVersion version(@PathVariable UUID id, @PathVariable UUID versionId) {
    return documents.version(id, versionId);
  }

  @GetMapping("/pages/{id}/sharing")
  WikiSharing.WikiPageSharing sharing(@PathVariable UUID id) {
    return sharing.get(id);
  }

  @PutMapping("/pages/{id}/sharing")
  WikiSharing.WikiPageSharing share(@PathVariable UUID id, @Valid @RequestBody WikiUpdateSharing req) {
    return sharing.put(id, req.workspaceAccess(), req.grants(), req.includeSubpages());
  }

  @GetMapping("/pages/{id}/comments")
  List<WikiComments.WikiComment> comments(@PathVariable UUID id) {
    return comments.list(id);
  }

  @PostMapping("/pages/{id}/comments")
  @ResponseStatus(HttpStatus.CREATED)
  WikiComments.WikiComment comment(@PathVariable UUID id, @Valid @RequestBody WikiAddComment req) {
    return comments.add(id, req.body(), req.quote(), req.parentId());
  }

  @PostMapping("/comments/{id}/resolve")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void resolve(@PathVariable UUID id) {
    comments.resolve(id, true);
  }

  @PostMapping("/comments/{id}/reopen")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void reopen(@PathVariable UUID id) {
    comments.resolve(id, false);
  }

  @DeleteMapping("/comments/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void deleteComment(@PathVariable UUID id) {
    comments.delete(id);
  }

  @PutMapping("/pages/{id}/lock")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void lock(@PathVariable UUID id) {
    extras.lock(id);
  }

  @DeleteMapping("/pages/{id}/lock")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unlock(@PathVariable UUID id) {
    extras.unlock(id);
  }

  @PostMapping("/pages/{id}/duplicate")
  @ResponseStatus(HttpStatus.CREATED)
  WikiPages.WikiPageNode duplicate(@PathVariable UUID id) {
    return pages.duplicate(id);
  }

  @GetMapping("/favourites")
  List<WikiPages.WikiPageNode> favourites() {
    return pages.favourites();
  }

  @PutMapping("/pages/{id}/favourite")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void favourite(@PathVariable UUID id) {
    pages.favourite(id, true);
  }

  @DeleteMapping("/pages/{id}/favourite")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void unfavourite(@PathVariable UUID id) {
    pages.favourite(id, false);
  }

  @GetMapping("/pages/{id}/notifications")
  WikiExtras.WikiNotifyMode notifyMode(@PathVariable UUID id) {
    return extras.notifyMode(id);
  }

  @PutMapping("/pages/{id}/notifications")
  WikiExtras.WikiNotifyMode setNotifyMode(@PathVariable UUID id, @Valid @RequestBody WikiSetNotify req) {
    return extras.setNotifyMode(id, req.mode());
  }

  @PostMapping("/pages/{id}/view")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void view(@PathVariable UUID id) {
    extras.recordView(id);
  }

  @GetMapping("/pages/{id}/analytics")
  WikiExtras.WikiAnalytics analytics(@PathVariable UUID id) {
    return extras.analytics(id);
  }

  /** A one-minute token to join the page's live channel on the gateway (cursors and edits). */
  @PostMapping("/pages/{id}/realtime")
  WikiPageToken realtime(@PathVariable UUID id) {
    var me = CurrentUser.require();
    String relation = pages.liveAccess(id);
    boolean canEdit = com.companybrain.access.PermissionEvaluator.rank(relation)
        >= com.companybrain.access.PermissionEvaluator.rank(WikiAccess.EDITOR);
    return new WikiPageToken(tokens.issuePage(me, id, canEdit), "page:" + id, canEdit, tokens.ttlSeconds());
  }
}
