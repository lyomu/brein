package com.companybrain.platform;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import com.companybrain.tenancy.RequestHost;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.NotBlank;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Where a workspace owner opens an export link. On the main site, because the workspace's own address may be suspended. */
@RestController
@RequestMapping("/api/v1/export-links")
class OwnerExportController {
  record OpenExportLink(@NotBlank String token, @NotBlank String email, @NotBlank String password, @Nullable String code) {}

  private final OwnerExports exports;

  OwnerExportController(OwnerExports exports) {
    this.exports = exports;
  }

  @PostMapping("/open")
  ResponseEntity<InputStreamResource> open(@RequestBody OpenExportLink req, HttpServletRequest http) throws IOException {
    if (RequestHost.of(http).kind() != RequestHost.Kind.ROOT) throw ApiException.notFound("Not found.");
    Path file = exports.open(req.token(), req.email(), req.password(), req.code());
    long size = Files.size(file);
    var body = new InputStreamResource(Files.newInputStream(file, StandardOpenOption.DELETE_ON_CLOSE));
    return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/zip")).contentLength(size)
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"workspace-export.zip\"").body(body);
  }
}
