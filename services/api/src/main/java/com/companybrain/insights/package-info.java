/**
 * Reports and dashboards over everything built so far (ADR 0025). Counts only, for people who manage
 * the workspace: no titles, no messages, nothing a person could not already be shown. Executive
 * briefings (ADR 0031) add the titles of goals and alerts, but only those the manager can already see.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Insights")
package com.companybrain.insights;
