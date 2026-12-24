/**
 * The workflow builder (ADR 0023, 0042): versioned graphs of steps (conditions, actions, approvals,
 * waits) started by an event, a schedule or a webhook, with a run history. Other modules fire triggers with {@link Automation#fire}
 * and add actions by providing an {@link ActionHandler}; this module depends on none of them.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Automation")
package com.companybrain.automation;
