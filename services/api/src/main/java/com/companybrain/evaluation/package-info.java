/**
 * The AI evaluation suite (ADR 0030): fixed, made-up cases that measure whether the configured model
 * stays grounded in its sources, cites them correctly and uses tools as it should. It uses no
 * company data, so it is safe to run at any time, and it never changes anything.
 */
@org.springframework.modulith.ApplicationModule(displayName = "AI evaluation")
package com.companybrain.evaluation;
