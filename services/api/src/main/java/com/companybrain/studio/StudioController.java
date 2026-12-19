package com.companybrain.studio;

import com.companybrain.shared.Nullable;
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
@RequestMapping("/api/v1/studio")
class StudioController {
  private final Studio studio;

  StudioController(Studio studio) {
    this.studio = studio;
  }

  record TasksRequest(UUID projectId) {}

  record TasksResult(int created) {}

  @PostMapping("/generate")
  Studio.DraftView generate(@RequestBody Studio.GenerateRequest body) {
    return studio.generate(body);
  }

  @GetMapping("/drafts")
  List<Studio.DraftView> list() {
    return studio.list();
  }

  @GetMapping("/drafts/{id}")
  Studio.DraftView get(@PathVariable UUID id) {
    return studio.mine(id);
  }

  @GetMapping("/drafts/{rootId}/versions")
  List<Studio.DraftView> versions(@PathVariable UUID rootId) {
    return studio.versions(rootId);
  }

  @DeleteMapping("/drafts/{rootId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID rootId) {
    studio.delete(rootId);
  }

  @PostMapping("/drafts/{id}/tasks")
  TasksResult tasks(@PathVariable UUID id, @RequestBody TasksRequest body) {
    return new TasksResult(studio.createTasks(id, body.projectId()));
  }
}
