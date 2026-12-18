package com.companybrain.wiki;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/wiki")
class WikiSuggestionsController {
  private final WikiSuggestions suggestions;

  WikiSuggestionsController(WikiSuggestions suggestions) {
    this.suggestions = suggestions;
  }

  /**
   * @param original the text on the page to change
   * @param proposed what to put there instead; empty suggests deleting it
   */
  record WikiSuggest(@NotBlank @Size(max = 2000) String original, @Size(max = 4000) String proposed, @Nullable @Size(max = 500) String note) {}

  record WikiDecide(boolean accept) {}

  @GetMapping("/pages/{id}/suggestions")
  List<WikiSuggestions.WikiSuggestion> list(@PathVariable UUID id) {
    return suggestions.list(id);
  }

  @PostMapping("/pages/{id}/suggestions")
  @ResponseStatus(HttpStatus.CREATED)
  WikiSuggestions.WikiSuggestion add(@PathVariable UUID id, @Valid @RequestBody WikiSuggest req) {
    return suggestions.add(id, req.original(), req.proposed() == null ? "" : req.proposed(), req.note());
  }

  @PostMapping("/suggestions/{id}/decide")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void decide(@PathVariable UUID id, @Valid @RequestBody WikiDecide req) {
    suggestions.decide(id, req.accept());
  }

  @DeleteMapping("/suggestions/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void withdraw(@PathVariable UUID id) {
    suggestions.withdraw(id);
  }
}
