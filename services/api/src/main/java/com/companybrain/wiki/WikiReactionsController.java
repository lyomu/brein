package com.companybrain.wiki;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/wiki/pages/{id}/reactions")
class WikiReactionsController {
  private final WikiReactions reactions;

  WikiReactionsController(WikiReactions reactions) {
    this.reactions = reactions;
  }

  /** @param commentId the comment reacted to; absent reacts to the page itself */
  record WikiReact(@NotBlank String emoji, @Nullable UUID commentId) {}

  @GetMapping
  List<WikiReactions.WikiReaction> list(@PathVariable UUID id) {
    return reactions.list(id);
  }

  @PutMapping
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void add(@PathVariable UUID id, @Valid @RequestBody WikiReact req) {
    reactions.add(id, req.emoji(), req.commentId());
  }

  @DeleteMapping
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void remove(@PathVariable UUID id, @Valid @RequestBody WikiReact req) {
    reactions.remove(id, req.emoji(), req.commentId());
  }
}
