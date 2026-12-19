package com.companybrain.mail;

import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Mail domains and mailboxes (ADR 0037). */
@RestController
@RequestMapping("/api/v1/mail")
class MailController {
  private final MailDomains domains;
  private final Mailboxes mailboxes;

  MailController(MailDomains domains, Mailboxes mailboxes) {
    this.domains = domains;
    this.mailboxes = mailboxes;
  }

  record AddDomain(@NotBlank String domain) {}

  record Discover(@NotBlank String address) {}

  record Members(List<UUID> members) {}

  @GetMapping("/domains")
  List<MailDomains.DomainView> domains() {
    return domains.list();
  }

  @PostMapping("/domains")
  @ResponseStatus(HttpStatus.CREATED)
  MailDomains.DomainView addDomain(@RequestBody AddDomain req) {
    return domains.add(req.domain());
  }

  @PostMapping("/domains/{id}/check")
  MailDomains.DomainView check(@PathVariable UUID id) {
    return domains.recheck(id);
  }

  @DeleteMapping("/domains/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void removeDomain(@PathVariable UUID id) {
    domains.remove(id);
  }

  @PostMapping("/discover")
  Mailboxes.ServerSettings discover(@RequestBody Discover req) {
    return mailboxes.discover(req.address());
  }

  @GetMapping("/mailboxes")
  List<Mailboxes.MailboxView> mailboxes() {
    return mailboxes.mine();
  }

  @PostMapping("/mailboxes")
  @ResponseStatus(HttpStatus.CREATED)
  Mailboxes.MailboxView connect(@RequestBody Mailboxes.Connect req) {
    return mailboxes.connect(req);
  }

  @PutMapping("/mailboxes/{id}/members")
  Mailboxes.MailboxView members(@PathVariable UUID id, @RequestBody Members req) {
    return mailboxes.setMembers(id, req.members() == null ? List.of() : req.members());
  }

  @DeleteMapping("/mailboxes/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void disconnect(@PathVariable UUID id) {
    mailboxes.disconnect(id);
  }
}
