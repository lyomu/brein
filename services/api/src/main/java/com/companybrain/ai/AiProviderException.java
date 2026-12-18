package com.companybrain.ai;

/**
 * A provider call failed. Messages carry the status and the provider's own message, never the
 * text sent or the key.
 *
 * @see #retryable()
 */
public class AiProviderException extends RuntimeException {
  private final int status;
  private final boolean retryable;

  public AiProviderException(int status, String message, boolean retryable, Throwable cause) {
    super(message, cause);
    this.status = status;
    this.retryable = retryable;
  }

  public AiProviderException(int status, String message, boolean retryable) {
    this(status, message, retryable, null);
  }

  /** The HTTP status, or 0 when the provider could not be reached or the answer was unreadable. */
  public int status() {
    return status;
  }

  /** Whether another attempt (or the next model in the route) might succeed: overload, rate limit, outage. */
  public boolean retryable() {
    return retryable;
  }

  static boolean retryableStatus(int status) {
    return status == 0 || status == 408 || status == 409 || status == 429 || status >= 500;
  }
}
