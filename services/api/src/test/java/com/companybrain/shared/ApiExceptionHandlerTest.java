package com.companybrain.shared;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.server.ResponseStatusException;

class ApiExceptionHandlerTest {
  private final ApiExceptionHandler handler = new ApiExceptionHandler();

  @Test
  void aCrashIsAPlain500ThatRevealsNothing() throws Exception {
    var res = handler.unexpected(new IllegalStateException("select secret from users"));
    assertThat(res.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
    assertThat(res.getBody().getDetail()).startsWith("Something went wrong").doesNotContain("secret");
    assertThat(res.getBody().getProperties()).containsEntry("code", "internal_error");
  }

  @Test
  void springsOwnErrorsKeepTheirStatusAndSecurityKeepsItsOwn() throws Exception {
    assertThat(handler.unexpected(new ResponseStatusException(HttpStatus.NOT_FOUND)).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    assertThatThrownBy(() -> handler.unexpected(new AccessDeniedException("no"))).isInstanceOf(AccessDeniedException.class);
  }
}
