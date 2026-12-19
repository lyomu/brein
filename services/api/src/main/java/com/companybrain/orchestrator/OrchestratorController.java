package com.companybrain.orchestrator;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.shared.ApiException;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/ai")
class OrchestratorController {
  private final Registry registry;
  private final Orchestrator orchestrator;
  private final PermissionService permissions;

  OrchestratorController(Registry registry, Orchestrator orchestrator, PermissionService permissions) {
    this.registry = registry;
    this.orchestrator = orchestrator;
    this.permissions = permissions;
  }

  record SkillInfo(String name, String description, List<String> tools, int maxSteps) {}

  record ToolInfo(String name, String description, @Schema(allowableValues = {"READ", "DRAFT", "CHANGE"}) String kind) {}

  record Catalogue(List<SkillInfo> skills, List<ToolInfo> tools) {}

  record RunSkillRequest(@Nullable String input) {}

  @GetMapping("/skills")
  Catalogue catalogue() {
    var me = CurrentUser.require();
    if (!permissions.tenantPermissions(Principal.membership(me.membershipId())).contains(Permissions.MEMBERS_VIEW)) {
      throw ApiException.forbidden("Skills are for workspace members.");
    }
    return new Catalogue(
        registry.skills().stream().map(s -> new SkillInfo(s.name(), s.description(), s.tools(), s.maxSteps())).toList(),
        registry.tools().stream().map(t -> new ToolInfo(t.name(), t.description(), t.kind().name())).toList());
  }

  @PostMapping("/skills/{name}/run")
  Orchestrator.RunResult run(@PathVariable String name, @RequestBody RunSkillRequest body) {
    return orchestrator.run(name, body.input());
  }
}
