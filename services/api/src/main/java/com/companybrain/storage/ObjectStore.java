package com.companybrain.storage;

/** Somewhere to keep file bytes. Keys are chosen by the caller and always start with the tenant id. */
public interface ObjectStore {
  /** False when no store is configured: callers then keep bytes in the database. */
  boolean enabled();

  void put(String key, byte[] bytes, String contentType);

  byte[] get(String key);

  void delete(String key);
}
