package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/** The SCIM 2.0 endpoint an identity provider calls. Every route needs a provisioning token. Errors use SCIM's own shape. */
@RestController
@RequestMapping(value = "/api/v1/scim/v2", produces = {"application/scim+json", "application/json"})
class ScimController {
  private static final MediaType SCIM = MediaType.parseMediaType("application/scim+json");

  private final Scim scim;

  ScimController(Scim scim) {
    this.scim = scim;
  }

  @GetMapping("/ServiceProviderConfig")
  Map<String, Object> config(@RequestHeader(value = "Authorization", required = false) String auth) {
    scim.authenticate(auth);
    return Map.of("schemas", List.of("urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"), "patch", Map.of("supported", true),
        "bulk", Map.of("supported", false), "filter", Map.of("supported", true, "maxResults", 200), "changePassword", Map.of("supported", false),
        "sort", Map.of("supported", false), "etag", Map.of("supported", false),
        "authenticationSchemes", List.of(Map.of("type", "oauthbearertoken", "name", "Bearer token", "description", "A provisioning token made in the workspace settings")));
  }

  @GetMapping("/Users")
  Map<String, Object> list(@RequestHeader(value = "Authorization", required = false) String auth, @RequestParam(required = false) String filter,
      @RequestParam(defaultValue = "1") int startIndex, @RequestParam(defaultValue = "100") int count) {
    scim.authenticate(auth);
    return scim.list(filter, startIndex, count);
  }

  @GetMapping("/Users/{id}")
  Map<String, Object> get(@RequestHeader(value = "Authorization", required = false) String auth, @PathVariable UUID id) {
    scim.authenticate(auth);
    return scim.get(id);
  }

  @PostMapping(value = "/Users", consumes = {"application/scim+json", "application/json"})
  ResponseEntity<Map<String, Object>> create(@RequestHeader(value = "Authorization", required = false) String auth, @RequestBody JsonNode body) {
    scim.authenticate(auth);
    return ResponseEntity.status(HttpStatus.CREATED).contentType(SCIM).body(scim.create(body, scim.defaultRole()));
  }

  @PutMapping(value = "/Users/{id}", consumes = {"application/scim+json", "application/json"})
  Map<String, Object> replace(@RequestHeader(value = "Authorization", required = false) String auth, @PathVariable UUID id, @RequestBody JsonNode body) {
    scim.authenticate(auth);
    return scim.replace(id, body);
  }

  @PatchMapping(value = "/Users/{id}", consumes = {"application/scim+json", "application/json"})
  Map<String, Object> patch(@RequestHeader(value = "Authorization", required = false) String auth, @PathVariable UUID id, @RequestBody JsonNode body) {
    scim.authenticate(auth);
    return scim.patch(id, body);
  }

  @DeleteMapping("/Users/{id}")
  ResponseEntity<Void> delete(@RequestHeader(value = "Authorization", required = false) String auth, @PathVariable UUID id) {
    scim.authenticate(auth);
    scim.delete(id);
    return ResponseEntity.noContent().build();
  }

  @ExceptionHandler(Scim.ScimError.class)
  ResponseEntity<Map<String, Object>> scimError(Scim.ScimError e) {
    return error(e.status, e.type, e.getMessage());
  }

  @ExceptionHandler(ApiException.class)
  ResponseEntity<Map<String, Object>> apiError(ApiException e) {
    return error(e.status().value(), null, e.getMessage());
  }

  private static ResponseEntity<Map<String, Object>> error(int status, String type, String detail) {
    var body = new LinkedHashMap<String, Object>();
    body.put("schemas", List.of("urn:ietf:params:scim:api:messages:2.0:Error"));
    body.put("status", String.valueOf(status));
    if (type != null) body.put("scimType", type);
    body.put("detail", detail);
    return ResponseEntity.status(status).contentType(SCIM).body(body);
  }
}
