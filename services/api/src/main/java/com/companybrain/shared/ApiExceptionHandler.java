package com.companybrain.shared;

import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

/** Errors as RFC 9457 problem details, each with a `code` the web app can switch on. */
@RestControllerAdvice
class ApiExceptionHandler {
  private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

  @ExceptionHandler(ApiException.class)
  ProblemDetail handle(ApiException e) {
    var problem = ProblemDetail.forStatusAndDetail(e.status(), e.getMessage());
    problem.setProperty("code", e.code());
    return problem;
  }

  @ExceptionHandler(MethodArgumentNotValidException.class)
  ProblemDetail invalid(MethodArgumentNotValidException e) {
    String detail = e.getBindingResult().getFieldErrors().stream()
        .map(f -> f.getField() + ": " + f.getDefaultMessage())
        .collect(Collectors.joining("; "));
    var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, detail);
    problem.setProperty("code", "invalid_request");
    return problem;
  }

  @ExceptionHandler({HttpMessageNotReadableException.class, TypeMismatchException.class})
  ProblemDetail unreadable(Exception e) {
    var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "The request could not be read.");
    problem.setProperty("code", "invalid_request");
    return problem;
  }

  /** The browser went away mid-response: there is nobody to answer. */
  @ExceptionHandler(AsyncRequestNotUsableException.class)
  void disconnected() {}

  /**
   * Anything nobody planned for. Without this the servlet container forwards to /error, which the
   * security rules deny, so a crash would reach the person as "You don't have access to this."
   */
  @ExceptionHandler(Exception.class)
  ResponseEntity<ProblemDetail> unexpected(Exception e) throws Exception {
    // Spring Security turns these into 401 and 403 itself.
    if (e instanceof AccessDeniedException || e instanceof AuthenticationException) throw e;
    // Spring MVC's own errors already know their status (unknown route, wrong method, missing parameter…).
    if (e instanceof ErrorResponse r) return ResponseEntity.status(r.getStatusCode()).headers(r.getHeaders()).body(r.getBody());
    log.error("Unexpected error", e);
    var problem = ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong. Please try again.");
    problem.setProperty("code", "internal_error");
    return ResponseEntity.internalServerError().body(problem);
  }
}
