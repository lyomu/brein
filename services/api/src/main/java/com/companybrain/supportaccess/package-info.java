/**
 * Support access (ADR 0041 decisions 29-35): a workspace lets Company Brain support in, read-only, for up to 72 hours and only to the
 * areas it chooses. Staff come in as a support session that belongs to nobody in the workspace, and every page they open is logged.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Support access")
package com.companybrain.supportaccess;
