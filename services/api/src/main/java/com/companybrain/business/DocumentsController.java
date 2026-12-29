package com.companybrain.business;

import com.companybrain.shared.ApiException;
import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The company's document templates, the client documents made from them, and clients' response targets (ADR 0055). */
@RestController
@RequestMapping("/api/v1/business/crm")
class DocumentsController {
  private final ClientDocuments documents;

  DocumentsController(ClientDocuments documents) {
    this.documents = documents;
  }

  record TemplateRequest(@NotBlank String name, @Nullable String description, @NotBlank String body, boolean makesContract, boolean setsResponseTargets,
      @Nullable Integer version) {}

  record ArchiveRequest(boolean archived) {}

  /** firstResponse, resolution and supportHours in words, such as "4 hours" and "Mon-Fri 08:00-17:00". */
  record TargetsRequest(@NotBlank String firstResponse, @Nullable String resolution, @NotBlank String supportHours, @NotBlank String timeZone,
      @NotNull LocalDate startsOn, @Nullable LocalDate endsOn) {}

  record DocumentRequest(@NotNull UUID templateId, @Nullable String title, @Nullable Map<String, String> fields, @Nullable @Valid TargetsRequest targets,
      @Nullable Boolean save) {}

  record PreviewResponse(String title, String body, List<String> missing) {}

  static ClientDocuments.Targets targets(@Nullable TargetsRequest t) {
    if (t == null) return null;
    int first = SupportHours.minutes(t.firstResponse());
    Integer resolution = t.resolution() == null || t.resolution().isBlank() ? null : SupportHours.minutes(t.resolution());
    if (t.endsOn() != null && t.endsOn().isBefore(t.startsOn())) throw ApiException.badRequest("bad_dates", "The end date is before the start date.");
    return new ClientDocuments.Targets(first, resolution, SupportHours.parse(t.supportHours(), SupportHours.zone(t.timeZone())), t.startsOn(), t.endsOn());
  }

  private static ClientDocuments.TemplateInput input(TemplateRequest r) {
    return new ClientDocuments.TemplateInput(r.name(), r.description(), r.body(), r.makesContract(), r.setsResponseTargets(), r.version());
  }

  @GetMapping("/document-templates")
  List<ClientDocuments.TemplateView> templates(@RequestParam(defaultValue = "false") boolean archived) {
    return documents.templates(archived);
  }

  @GetMapping("/document-templates/{id}")
  ClientDocuments.TemplateView template(@PathVariable UUID id) {
    return documents.template(id);
  }

  @PostMapping("/document-templates")
  ClientDocuments.TemplateView createTemplate(@Valid @RequestBody TemplateRequest r) {
    return documents.createTemplate(input(r));
  }

  @PutMapping("/document-templates/{id}")
  ClientDocuments.TemplateView updateTemplate(@PathVariable UUID id, @Valid @RequestBody TemplateRequest r) {
    return documents.updateTemplate(id, input(r));
  }

  @PostMapping("/document-templates/{id}/archive")
  ClientDocuments.TemplateView archiveTemplate(@PathVariable UUID id, @RequestBody ArchiveRequest r) {
    return documents.archiveTemplate(id, r.archived());
  }

  @GetMapping("/customers/{id}/documents")
  List<ClientDocuments.DocumentView> list(@PathVariable UUID id) {
    return documents.documents(id);
  }

  /** save: false shows the filled text and what is still to be confirmed, writing nothing. */
  @PostMapping("/customers/{id}/documents")
  Object create(@PathVariable UUID id, @Valid @RequestBody DocumentRequest r) {
    var fields = r.fields() == null ? Map.<String, String>of() : r.fields();
    if (Boolean.FALSE.equals(r.save())) {
      var d = documents.preview(id, r.templateId(), r.title(), fields, targets(r.targets()));
      return new PreviewResponse(d.title(), d.body(), d.missing());
    }
    return documents.create(id, r.templateId(), r.title(), fields, targets(r.targets()));
  }

  @GetMapping("/documents/{id}")
  ClientDocuments.DocumentView document(@PathVariable UUID id) {
    return documents.document(id);
  }

  @DeleteMapping("/documents/{id}")
  void delete(@PathVariable UUID id) {
    documents.delete(id);
  }

  @GetMapping("/customers/{id}/response-targets")
  List<ResponseTargets.View> responseTargets(@PathVariable UUID id) {
    return documents.responseTargets(id);
  }
}
