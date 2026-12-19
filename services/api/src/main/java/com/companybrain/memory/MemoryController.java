package com.companybrain.memory;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/memory")
class MemoryController {
  private final Memory memory;

  MemoryController(Memory memory) {
    this.memory = memory;
  }

  record CreateMemory(@NotBlank String kind, @NotBlank String title, @NotBlank String body, @NotBlank String scope, @Nullable UUID teamId,
      @Nullable String sourceType, @Nullable UUID sourceId, @Nullable String sourceLabel, @Nullable Instant expiresAt) {}

  record CorrectMemory(@Nullable String title, @Nullable String body, @Nullable String note, @Nullable Instant expiresAt, @Nullable Boolean clearExpiry) {}

  @GetMapping
  List<Memory.MemoryEntry> list(@RequestParam(required = false) String kind, @RequestParam(required = false) String q) {
    return memory.list(kind, q);
  }

  @GetMapping("/recall")
  List<Memory.MemoryEntry> recall(@RequestParam String q, @RequestParam(defaultValue = "8") int limit) {
    return memory.recall(q, limit);
  }

  @GetMapping("/{id}")
  Memory.MemoryEntry get(@PathVariable UUID id) {
    return memory.get(id);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Memory.MemoryEntry create(@Valid @RequestBody CreateMemory r) {
    return memory.create(r.kind(), r.title(), r.body(), r.scope(), r.teamId(), r.sourceType(), r.sourceId(), r.sourceLabel(), r.expiresAt());
  }

  @PatchMapping("/{id}")
  Memory.MemoryEntry correct(@PathVariable UUID id, @RequestBody CorrectMemory r) {
    return memory.correct(id, r.title(), r.body(), r.note(), r.expiresAt(), Boolean.TRUE.equals(r.clearExpiry()));
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    memory.delete(id);
  }
}
