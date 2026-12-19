/**
 * Custom applications (ADR 0034): small trackers and calculators built from a validated spec. A spec is
 * data (columns, inputs, formulas), never code, so an app made by a person or by a model can only do what
 * the platform's own components do. Apps are versioned, shared per person, and a model may draft one but
 * never saves it.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Custom apps")
package com.companybrain.apps;
