/**
 * The workflow builder (ADR 0023): rules with a trigger, conditions and actions, approvals, outgoing
 * and incoming webhooks, and a run history. Other modules fire triggers with {@link Automation#fire}
 * and add actions by providing an {@link ActionHandler}; this module depends on none of them.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Automation")
package com.companybrain.automation;
