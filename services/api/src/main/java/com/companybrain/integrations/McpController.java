package com.companybrain.integrations;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Connected MCP servers (ADR 0034). Managers only. */
@RestController
@RequestMapping("/api/v1/integrations/mcp")
class McpController {
  private final Mcp mcp;

  McpController(Mcp mcp) {
    this.mcp = mcp;
  }

  record McpAddRequest(@NotBlank String name, @NotBlank String url, @Nullable String token) {}

  record McpToolsRequest(List<String> tools) {}

  record McpEnabledRequest(@Nullable Boolean enabled) {}

  @GetMapping
  List<Mcp.McpServer> list() {
    return mcp.list();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  Mcp.McpServer add(@Valid @RequestBody McpAddRequest r) {
    return mcp.add(r.name(), r.url(), r.token());
  }

  @PostMapping("/{id}/discover")
  Mcp.McpServer discover(@PathVariable UUID id) {
    return mcp.discover(id);
  }

  @PutMapping("/{id}/tools")
  Mcp.McpServer tools(@PathVariable UUID id, @RequestBody McpToolsRequest r) {
    return mcp.setAllowed(id, r.tools() == null ? List.of() : r.tools());
  }

  @PatchMapping("/{id}")
  Mcp.McpServer enabled(@PathVariable UUID id, @RequestBody McpEnabledRequest r) {
    return mcp.setEnabled(id, !Boolean.FALSE.equals(r.enabled()));
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    mcp.delete(id);
  }
}
