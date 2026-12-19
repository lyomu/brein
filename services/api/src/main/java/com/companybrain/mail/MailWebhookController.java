package com.companybrain.mail;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

/** Where Amazon SES (through SNS) and Postmark report bounces and spam complaints (ADR 0037). */
@RestController
class MailWebhookController {
  private final MailOutbox outbox;

  MailWebhookController(MailOutbox outbox) {
    this.outbox = outbox;
  }

  @PostMapping("/api/v1/webhooks/mail/{provider}/{token}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void hook(@PathVariable String provider, @PathVariable String token, @RequestBody JsonNode body) {
    outbox.handleWebhook(provider, token, body);
  }
}
