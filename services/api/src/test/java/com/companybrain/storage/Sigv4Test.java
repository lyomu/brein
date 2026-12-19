package com.companybrain.storage;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

/** The signing is checked against the worked example in Amazon's own documentation (GET Object with a Range header). */
class Sigv4Test {
  @Test
  void matchesTheDocumentedExample() {
    var headers = Map.of(
        "host", "examplebucket.s3.amazonaws.com",
        "range", "bytes=0-9",
        "x-amz-content-sha256", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        "x-amz-date", "20130524T000000Z");
    var signed = Sigv4.sign("GET", "/test.txt", "", headers, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        "20130524T000000Z", "us-east-1", "s3", "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY");
    assertThat(signed.signature()).isEqualTo("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    assertThat(signed.signedHeaders()).isEqualTo("host;range;x-amz-content-sha256;x-amz-date");
  }

  @Test
  void hashesNothingAsTheKnownEmptyDigest() {
    assertThat(Sigv4.sha256Hex(new byte[0])).isEqualTo("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  }
}
