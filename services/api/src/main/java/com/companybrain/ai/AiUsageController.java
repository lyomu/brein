package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/ai")
class AiUsageController {
  private final AiUsageReport report;
  private final AiBudget budget;
  private final PermissionService permissions;

  AiUsageController(AiUsageReport report, AiBudget budget, PermissionService permissions) {
    this.report = report;
    this.budget = budget;
    this.permissions = permissions;
  }

  /** @param limitDollars the monthly budget in US dollars; null removes it */
  record AiBudgetUpdate(@Nullable Double limitDollars, int alertPercent, boolean hardStop) {}

  @GetMapping("/usage")
  AiUsageReport.AiUsageSummary usage(@RequestParam(defaultValue = "30") int days) {
    return report.summary(days);
  }

  @GetMapping("/budget")
  AiBudget.Status budget() {
    requireAdmin();
    return budget.status();
  }

  @PutMapping("/budget")
  AiBudget.Status setBudget(@RequestBody AiBudgetUpdate r) {
    var me = requireAdmin();
    Long micros = r.limitDollars() == null ? null : Math.round(r.limitDollars() * 1_000_000d);
    return budget.set(micros, r.alertPercent() == 0 ? 80 : r.alertPercent(), r.hardStop(), me.membershipId());
  }

  private com.companybrain.shared.SessionUser requireAdmin() {
    var me = CurrentUser.require();
    permissions.require(Principal.membership(me.membershipId()), Permissions.AGENTS_MANAGE, Scope.TENANT);
    return me;
  }
}
