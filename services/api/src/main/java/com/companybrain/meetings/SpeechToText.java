package com.companybrain.meetings;

/** Turns meeting audio into text. The audio is passed through and never stored. */
public interface SpeechToText {
  boolean enabled();

  /** @throws com.companybrain.shared.ApiException when the service is off, unreachable or answers badly */
  String transcribe(String fileName, String contentType, byte[] audio);
}
