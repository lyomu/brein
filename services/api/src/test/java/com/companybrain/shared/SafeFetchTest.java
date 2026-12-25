package com.companybrain.shared;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.URI;
import org.junit.jupiter.api.Test;

/** The mail picture proxy and chat link previews must never be able to reach our own network (ADR 0037, ADR 0024). */
class SafeFetchTest {
  private static boolean blocked(String ip) throws Exception {
    return SafeFetch.blocked(InetAddress.getByName(ip));
  }

  @Test
  void privateAndSpecialAddressesAreBlocked() throws Exception {
    for (var ip : new String[] {"127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
        "255.255.255.255", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "2001:db8::1"}) {
      assertThat(blocked(ip)).as(ip).isTrue();
    }
  }

  @Test
  void publicAddressesPass() throws Exception {
    for (var ip : new String[] {"93.184.216.34", "8.8.8.8", "151.101.1.69", "2606:4700:4700::1111"}) {
      assertThat(blocked(ip)).as(ip).isFalse();
    }
  }

  @Test
  void linksAreVettedBeforeAnythingIsFetched() {
    var guard = new SafeFetch(false, false, 1024, 1000, "test");
    assertThatThrownBy(() -> guard.vet(URI.create("http://93.184.216.34/a.png"))).hasMessageContaining("https");
    assertThatThrownBy(() -> guard.vet(URI.create("ftp://93.184.216.34/a.png"))).hasMessageContaining("https");
    assertThatThrownBy(() -> guard.vet(URI.create("https://user:pw@93.184.216.34/a.png"))).hasMessageContaining("user name");
    assertThatThrownBy(() -> guard.vet(URI.create("https://93.184.216.34:6379/a.png"))).hasMessageContaining("port");
    assertThatThrownBy(() -> guard.vet(URI.create("https://127.0.0.1/a.png"))).hasMessageContaining("private");
    assertThatThrownBy(() -> guard.vet(URI.create("https://169.254.169.254/latest/meta-data"))).hasMessageContaining("private");
    assertThatThrownBy(() -> guard.vet(URI.create("https://localhost/a.png"))).hasMessageContaining("private");
    assertThat(guard.vet(URI.create("https://93.184.216.34/a.png"))).hasSize(1);
  }
}
