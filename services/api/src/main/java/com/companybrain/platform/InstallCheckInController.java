package com.companybrain.platform;

import com.companybrain.shared.Nullable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * Where self-hosted installs report in, if their owner turned it on (ADR 0043). No session: the install's check-in token,
 * issued when we recorded its licence, is the only credential. Only a version and two counts are accepted.
 */
@RestController
class InstallCheckInController {
  private final Installs installs;

  InstallCheckInController(Installs installs) {
    this.installs = installs;
  }

  @PostMapping("/api/v1/webhooks/install-check-in")
  Installs.CheckInReply checkIn(@RequestHeader(name = "X-Check-In-Token", required = false) @Nullable String token, @RequestBody Installs.CheckIn body) {
    return installs.checkIn(token, body);
  }
}
