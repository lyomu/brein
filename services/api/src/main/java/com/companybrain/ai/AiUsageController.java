package com.companybrain.ai;

import com.companybrain.access.PermissionService;
import com.companybrain.access.Permissions;
import com.companybrain.access.Principal;
import com.companybrain.access.Scope;
import com.companybrain.shared.CurrentUser;
import com.companybrain.shared.Nullable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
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
  private final AiLimits limits;

  AiUsageController(AiUsageReport report, AiBudget budget, PermissionService permissions, AiLimits limits) {
    this.limits = limits;
    this.report = report;
    this.budget = budget;
    this.permissions = permissions;
  }

  /** @param limitDollars the monthly budget in US dollars; null removes it */
  record AiBudgetUpdate(@Nullable Double limitDollars, int alertPercent, boolean hardStop) {}

  /** @param limitDollars a monthly limit in US dollars; null removes it */
  record AiLimitUpdate(@Nullable Double limitDollars) {}

  /**
   * @param mode "default" follows the default limit, "amount" sets this person's own, "none" means no limit
   * @param limitDollars the amount when mode is "amount"
   */
  record AiPersonLimitUpdate(String mode, @Nullable Double limitDollars) {}

  private static @Nullable Long micros(@Nullable Double dollars) {
    return dollars == null ? null : Math.round(dollars * 1_000_000d);
  }

  /** Limits per person and agent this month, for people who manage AI (AC-2). */
  @GetMapping("/limits")
  AiLimits.AiLimitsView limits() {
    return limits.view();
  }

  @PutMapping("/limits/default")
  AiLimits.AiLimitsView setDefaultLimit(@RequestBody AiLimitUpdate r) {
    return limits.setDefault(micros(r.limitDollars()));
  }

  @PutMapping("/limits/people/{membershipId}")
  AiLimits.AiLimitsView setPersonLimit(@PathVariable java.util.UUID membershipId, @RequestBody AiPersonLimitUpdate r) {
    return limits.setPerson(membershipId, r.mode(), micros(r.limitDollars()));
  }

  @PutMapping("/limits/agents/{agentId}")
  AiLimits.AiLimitsView setAgentLimit(@PathVariable java.util.UUID agentId, @RequestBody AiLimitUpdate r) {
    return limits.setAgent(agentId, micros(r.limitDollars()));
  }

  /** The signed-in person's own month: limit, used, left, and which features it went on. */
  @GetMapping("/limits/me")
  AiLimits.MyAiUsage myUsage() {
    return limits.mine();
  }

  /** The people the signed-in person manages in the people records, read-only. Amounts and features only. */
  @GetMapping("/limits/team")
  AiLimits.TeamAiUsage teamUsage() {
    return limits.team();
  }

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
