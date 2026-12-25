package com.companybrain.chat;

import com.companybrain.realtime.ChatTokens;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/chat")
class ChatController {
  private final Chat chat;
  private final ChatTokens tokens;
  private final ChatPreviews previews;

  ChatController(Chat chat, ChatTokens tokens, ChatPreviews previews) {
    this.chat = chat;
    this.tokens = tokens;
    this.previews = previews;
  }

  record CreateChannel(@NotBlank @Size(max = 80) String name, @Nullable @Size(max = 300) String topic, @Nullable Boolean isPrivate,
      @Nullable Boolean announcement, @Nullable List<UUID> memberIds) {}

  record OpenDm(@NotNull UUID personId) {}

  record CreateGroup(@Nullable @Size(max = 80) String name, @NotNull List<UUID> memberIds) {}

  record AddMembers(@NotNull List<UUID> memberIds) {}

  record UpdateChannel(@Nullable String name, @Nullable String topic, @Nullable Boolean announcement, @Nullable Boolean archived, @Nullable Boolean muted) {}

  record PostMessage(@Nullable @Size(max = 4000) String body, @Nullable UUID parentId, @Nullable List<UUID> fileIds, @Nullable List<UUID> mentionIds) {}

  record EditMessage(@NotBlank @Size(max = 4000) String body) {}

  record React(@NotBlank String emoji, boolean on) {}

  record Toggle(boolean on) {}

  record RoomToken(String token, String topic, int expiresInSeconds) {}

  @GetMapping("/channels")
  List<Chat.ChannelView> channels() {
    return chat.channels();
  }

  @GetMapping("/channels/{id}")
  Chat.ChannelView channel(@PathVariable UUID id) {
    return chat.channel(id);
  }

  @PostMapping("/channels")
  @ResponseStatus(HttpStatus.CREATED)
  Chat.ChannelView create(@Valid @RequestBody CreateChannel r) {
    return chat.create(r.name(), r.topic(), Boolean.TRUE.equals(r.isPrivate()), Boolean.TRUE.equals(r.announcement()), r.memberIds());
  }

  @PostMapping("/direct")
  Chat.ChannelView direct(@Valid @RequestBody OpenDm r) {
    return chat.openDm(r.personId());
  }

  @PostMapping("/groups")
  @ResponseStatus(HttpStatus.CREATED)
  Chat.ChannelView group(@Valid @RequestBody CreateGroup r) {
    return chat.createGroup(r.name(), r.memberIds());
  }

  @PostMapping("/channels/{id}/join")
  Chat.ChannelView join(@PathVariable UUID id) {
    return chat.join(id);
  }

  @PostMapping("/channels/{id}/leave")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void leave(@PathVariable UUID id) {
    chat.leave(id);
  }

  @PostMapping("/channels/{id}/members")
  Chat.ChannelView addMembers(@PathVariable UUID id, @Valid @RequestBody AddMembers r) {
    return chat.addMembers(id, r.memberIds());
  }

  @PatchMapping("/channels/{id}")
  Chat.ChannelView update(@PathVariable UUID id, @RequestBody UpdateChannel r) {
    return chat.update(id, r.name(), r.topic(), r.announcement(), r.archived(), r.muted());
  }

  @PostMapping("/channels/{id}/read")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void read(@PathVariable UUID id) {
    chat.markRead(id);
  }

  @GetMapping("/channels/{id}/messages")
  List<Chat.MessageView> messages(@PathVariable UUID id, @RequestParam(required = false) Instant before,
      @RequestParam(required = false) Instant after, @RequestParam(required = false) UUID around, @RequestParam(defaultValue = "50") int limit) {
    return chat.messages(id, before, after, around, limit);
  }

  @GetMapping("/channels/{id}/pins")
  List<Chat.MessageView> pins(@PathVariable UUID id) {
    return chat.pins(id);
  }

  @GetMapping("/channels/{id}/shared")
  Chat.Shared shared(@PathVariable UUID id) {
    return chat.shared(id);
  }

  @GetMapping("/messages/{id}")
  Chat.MessageView message(@PathVariable UUID id) {
    return chat.messageView(id);
  }

  @PutMapping("/messages/{id}/pin")
  Chat.MessageView pin(@PathVariable UUID id, @RequestBody Toggle r) {
    return chat.pin(id, r.on());
  }

  @PutMapping("/messages/{id}/saved")
  Chat.MessageView save(@PathVariable UUID id, @RequestBody Toggle r) {
    return chat.save(id, r.on());
  }

  @GetMapping("/saved")
  List<Chat.SavedItem> saved() {
    return chat.saved();
  }

  /** A link preview's picture, fetched through Brain so the reader's browser never contacts the linked site. */
  @GetMapping("/previews/{id}/image")
  ResponseEntity<byte[]> previewImage(@PathVariable UUID id) {
    var img = previews.image(chat.previewImage(id));
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_TYPE, img.contentType())
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePrivate())
        .body(img.bytes());
  }

  @PostMapping("/channels/{id}/messages")
  @ResponseStatus(HttpStatus.CREATED)
  Chat.MessageView post(@PathVariable UUID id, @Valid @RequestBody PostMessage r) {
    return chat.post(id, r.body(), r.parentId(), r.fileIds(), r.mentionIds());
  }

  @GetMapping("/messages/{id}/thread")
  List<Chat.MessageView> thread(@PathVariable UUID id) {
    return chat.thread(id);
  }

  @GetMapping("/threads")
  List<Chat.ThreadSummary> threads() {
    return chat.myThreads();
  }

  @PatchMapping("/messages/{id}")
  Chat.MessageView edit(@PathVariable UUID id, @Valid @RequestBody EditMessage r) {
    return chat.edit(id, r.body());
  }

  @DeleteMapping("/messages/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    chat.delete(id);
  }

  @PutMapping("/messages/{id}/reaction")
  Chat.MessageView react(@PathVariable UUID id, @Valid @RequestBody React r) {
    return chat.react(id, r.emoji(), r.on());
  }

  @GetMapping("/search")
  List<Chat.Hit> search(@RequestParam String q, @RequestParam(defaultValue = "30") int limit) {
    return chat.search(q, limit);
  }

  /** The file's bytes are the request body; its name and type come as parameters. */
  @PostMapping(value = "/channels/{id}/files", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
  @ResponseStatus(HttpStatus.CREATED)
  Chat.FileView upload(@PathVariable UUID id, @RequestParam String name, @RequestParam(required = false) String type, @RequestBody byte[] bytes) {
    return chat.upload(id, name, type, bytes);
  }

  /** Images show inline; everything else downloads. Never sniffed, never scripted. */
  @GetMapping("/files/{id}")
  ResponseEntity<byte[]> file(@PathVariable UUID id) {
    var f = chat.file(id);
    boolean image = f.contentType().matches("image/(png|jpeg|gif|webp)");
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_TYPE, image ? f.contentType() : MediaType.APPLICATION_OCTET_STREAM_VALUE)
        .header(HttpHeaders.CONTENT_DISPOSITION, (image ? "inline" : "attachment") + "; filename=\"" + f.name() + "\"")
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .cacheControl(CacheControl.noStore())
        .body(f.bytes());
  }

  /** A one-minute token to join the channel's live room on the gateway (typing, who is here). */
  @PostMapping("/channels/{id}/realtime")
  RoomToken realtime(@PathVariable UUID id) {
    chat.requireOpen(id);
    return new RoomToken(tokens.issueRoom(CurrentUser.require(), id), "room:" + id, tokens.ttlSeconds());
  }
}
