package com.companybrain.files;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Files on any record: /files/on/{type}/{id} lists and adds, /files/{id} downloads and removes. */
@RestController
@RequestMapping("/api/v1/files")
class FilesController {
  private final RecordFiles files;

  FilesController(RecordFiles files) {
    this.files = files;
  }

  @GetMapping("/on/{type}/{id}")
  List<RecordFiles.RecordFile> list(@PathVariable String type, @PathVariable UUID id) {
    return files.list(type, id);
  }

  /** The file's bytes are the request body; its name and type come as parameters. */
  @PostMapping(value = "/on/{type}/{id}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
  @ResponseStatus(HttpStatus.CREATED)
  RecordFiles.RecordFile upload(@PathVariable String type, @PathVariable UUID id, @RequestParam String name,
      @RequestParam(required = false) String contentType, @RequestBody byte[] bytes) {
    return files.upload(type, id, name, contentType, bytes);
  }

  @GetMapping("/{id}")
  ResponseEntity<byte[]> download(@PathVariable UUID id) {
    var f = files.download(id);
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_OCTET_STREAM_VALUE)
        .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(f.name(), StandardCharsets.UTF_8).build().toString())
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .cacheControl(CacheControl.noStore())
        .body(f.bytes());
  }

  /** The file as a picture to show in a page; refused unless its bytes are a PNG, JPEG, GIF or WebP picture. */
  @GetMapping("/{id}/picture")
  ResponseEntity<byte[]> picture(@PathVariable UUID id) {
    var p = files.picture(id);
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_TYPE, p.contentType())
        .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline().build().toString())
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePrivate())
        .body(p.bytes());
  }

  @DeleteMapping("/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    files.delete(id);
  }
}
