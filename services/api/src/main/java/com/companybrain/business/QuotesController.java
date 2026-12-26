package com.companybrain.business;

import com.companybrain.shared.Nullable;
import jakarta.validation.Valid;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Products and quotes (ADR 0043). Needs crm.manage. */
@RestController
@RequestMapping("/api/v1/business/crm")
class QuotesController {
  private final Quotes quotes;

  QuotesController(Quotes quotes) {
    this.quotes = quotes;
  }

  record ProductRequest(@NotBlank String name, @Nullable String code, @Nullable String description, long unitPriceCents, @Nullable Boolean active, @Nullable String unit,
      @Nullable Integer taxRateBp) {}

  /** markWon: also win the deal; false when left out. */
  record QuoteAcceptRequest(@Nullable Boolean markWon) {}

  @GetMapping("/products")
  List<Quotes.Product> products() {
    return quotes.products();
  }

  @PostMapping("/products")
  @ResponseStatus(HttpStatus.CREATED)
  List<Quotes.Product> addProduct(@Valid @RequestBody ProductRequest r) {
    return quotes.saveProduct(null, r.name(), r.code(), r.description(), r.unitPriceCents(), r.active() == null || r.active(), r.unit(), r.taxRateBp());
  }

  @PutMapping("/products/{id}")
  List<Quotes.Product> updateProduct(@PathVariable UUID id, @Valid @RequestBody ProductRequest r) {
    return quotes.saveProduct(id, r.name(), r.code(), r.description(), r.unitPriceCents(), r.active() == null || r.active(), r.unit(), r.taxRateBp());
  }

  @DeleteMapping("/products/{id}")
  List<Quotes.Product> deleteProduct(@PathVariable UUID id) {
    return quotes.deleteProduct(id);
  }

  /** Every quote, or one opportunity's or one customer's. */
  @GetMapping("/quotes")
  List<Quotes.QuoteSummary> quotes(@RequestParam(required = false) @Nullable UUID opportunityId, @RequestParam(required = false) @Nullable UUID customerId) {
    return quotes.quotes(opportunityId, customerId);
  }

  @GetMapping("/quotes/{id}")
  Quotes.Quote quote(@PathVariable UUID id) {
    return quotes.quote(id);
  }

  @PostMapping("/opportunities/{id}/quotes")
  @ResponseStatus(HttpStatus.CREATED)
  Quotes.Quote create(@PathVariable UUID id, @RequestBody(required = false) @Nullable Quotes.QuoteInput r) {
    return quotes.create(id, r);
  }

  @PutMapping("/quotes/{id}")
  Quotes.Quote update(@PathVariable UUID id, @RequestBody Quotes.QuoteInput r) {
    return quotes.update(id, r);
  }

  @PostMapping("/quotes/{id}/send")
  Quotes.Quote send(@PathVariable UUID id) {
    return quotes.send(id);
  }

  @PostMapping("/quotes/{id}/accept")
  Quotes.Quote accept(@PathVariable UUID id, @RequestBody(required = false) @Nullable QuoteAcceptRequest r) {
    return quotes.accept(id, r != null && Boolean.TRUE.equals(r.markWon()));
  }

  @PostMapping("/quotes/{id}/decline")
  Quotes.Quote decline(@PathVariable UUID id) {
    return quotes.decline(id);
  }

  @PostMapping("/quotes/{id}/revise")
  @ResponseStatus(HttpStatus.CREATED)
  Quotes.Quote revise(@PathVariable UUID id) {
    return quotes.revise(id);
  }

  @DeleteMapping("/quotes/{id}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void delete(@PathVariable UUID id) {
    quotes.delete(id);
  }
}
