/**
 * Who can do what. Roles (bundles of permissions) given at a scope that carries down the
 * hierarchy, plus item-level sharing. Every permission check in the API goes through
 * {@link com.companybrain.access.PermissionService}.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Access")
package com.companybrain.access;
