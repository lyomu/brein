/**
 * Object storage for files (ADR 0032): a small interface and an S3-compatible client (MinIO in the
 * compose stack) signed with AWS Signature V4, written on the JDK HTTP client so no new dependency
 * is needed. When no endpoint is configured the store is off and callers keep bytes in the database.
 */
@org.springframework.modulith.ApplicationModule(displayName = "Storage")
package com.companybrain.storage;
