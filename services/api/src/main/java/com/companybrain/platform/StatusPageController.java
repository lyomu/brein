package com.companybrain.platform;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The public status page from the console's side (ADR 0050): when it was last published, a preview, and publishing now. */
@RestController
@RequestMapping("/api/v1/platform/status-page")
class StatusPageController {
  private final StatusPage page;

  StatusPageController(StatusPage page) {
    this.page = page;
  }

  @GetMapping
  @StaffOnly(StaffPermission.VIEW)
  StatusPage.StatusPageState state() {
    return page.state();
  }

  /** Exactly what the public sees, served here so staff can check it before pointing anyone at it. */
  @GetMapping("/preview")
  @StaffOnly(StaffPermission.VIEW)
  ResponseEntity<String> preview() {
    return ResponseEntity.ok().contentType(new MediaType(MediaType.TEXT_HTML, java.nio.charset.StandardCharsets.UTF_8))
        .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'").body(page.preview());
  }

  @PostMapping("/publish")
  @StaffOnly(StaffPermission.WORKSPACE_MANAGE)
  StatusPage.StatusPageState publish() {
    return page.publish();
  }
}
