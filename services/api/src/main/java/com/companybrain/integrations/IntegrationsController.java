package com.companybrain.integrations;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.net.URI;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class IntegrationsController {
  private final Integrations integrations;

  IntegrationsController(Integrations integrations) {
    this.integrations = integrations;
  }

  record ConnectStart(String url) {}

  record TeamsWebhook(@NotBlank String url) {}

  record WebhookSecretRequest(@org.springframework.lang.Nullable String secret) {}

  record TestMessage(@org.springframework.lang.Nullable String channel, @NotBlank String text) {}

  record Sent(String result) {}

  @GetMapping("/integrations")
  List<Integrations.ProviderView> list() {
    return integrations.list();
  }

  @PostMapping("/integrations/{provider}/connect")
  ConnectStart connect(@PathVariable String provider) {
    return new ConnectStart(integrations.startConnect(provider));
  }

  /** Where the provider sends the browser back. Needs the signed-in session of the person who started it. */
  @GetMapping("/integrations/callback/{provider}")
  ResponseEntity<Void> callback(@PathVariable String provider, @RequestParam(required = false) String code, @RequestParam(required = false) String state,
      @RequestParam(required = false) String error, jakarta.servlet.http.HttpServletRequest http) {
    String back = com.companybrain.tenancy.WorkspacePath.page(http, integrations.callback(provider, code, state, error));
    return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(back)).build();
  }

  @PostMapping("/integrations/teams/webhook")
  Integrations.IntegrationView teams(@Valid @RequestBody TeamsWebhook r) {
    return integrations.connectTeams(r.url());
  }

  @PostMapping("/integrations/{id}/sync")
  Integrations.SyncResult sync(@PathVariable UUID id) {
    return integrations.sync(id);
  }

  @GetMapping("/integrations/{id}/log")
  List<Integrations.LogEntry> log(@PathVariable UUID id) {
    return integrations.log(id);
  }

  @PostMapping("/integrations/{id}/webhook")
  Integrations.WebhookSetup webhook(@PathVariable UUID id, @RequestBody(required = false) WebhookSecretRequest r) {
    return integrations.webhookSecret(id, r == null ? null : r.secret());
  }

  /** atProvider: "revoked" (the provider withdrew our access too), "not_offered" (it has no way to) or "failed". */
  record Disconnected(@io.swagger.v3.oas.annotations.media.Schema(allowableValues = {"revoked", "not_offered", "failed"}) String atProvider) {}

  @DeleteMapping("/integrations/{id}")
  Disconnected disconnect(@PathVariable UUID id) {
    return new Disconnected(integrations.disconnect(id));
  }

  /** The workspace's own app with a service, entered by someone who manages the workspace. */
  @PutMapping("/integrations/{provider}/app")
  List<Integrations.ProviderView> saveApp(@PathVariable String provider, @RequestBody Integrations.AppInput r) {
    return integrations.saveApp(provider, r);
  }

  @DeleteMapping("/integrations/{provider}/app")
  List<Integrations.ProviderView> removeApp(@PathVariable String provider) {
    return integrations.removeApp(provider);
  }

  @PostMapping("/integrations/{provider}/test-message")
  Sent testMessage(@PathVariable String provider, @Valid @RequestBody TestMessage r) {
    return new Sent(integrations.sendTest(provider, r.channel(), r.text()));
  }

  /** Providers call this with no session: the signature, checked against the secret saved for the connection, is the proof. */
  @PostMapping("/webhooks/integrations/{id}")
  ResponseEntity<String> incoming(@PathVariable UUID id, @RequestHeader HttpHeaders headers, @RequestParam(required = false) String validationToken, @RequestBody(required = false) byte[] body) {
    var lower = new HashMap<String, String>();
    headers.forEach((k, v) -> lower.put(k.toLowerCase(), v.isEmpty() ? "" : v.get(0)));
    var r = integrations.webhook(id, lower, validationToken, body == null ? new byte[0] : body);
    return ResponseEntity.status(r.status()).header(HttpHeaders.CONTENT_TYPE, r.contentType()).body(r.body());
  }
}
