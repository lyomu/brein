package com.companybrain.storage;

import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Checks attachment bytes for viruses. The real one talks to a ClamAV daemon; tests use a stand-in that speaks the same protocol. */
public interface AttachmentScanner {
  /** clean, infected or error (the scanner could not be reached, so the check is tried again later). */
  record Result(String status, String detail) {}

  boolean configured();

  Result scan(byte[] bytes);

  @Component
  class ClamAv implements AttachmentScanner {
    private final String host;
    private final int port;

    ClamAv(@Value("${cb.mail.clamav.host:}") String host, @Value("${cb.mail.clamav.port:3310}") int port) {
      this.host = host;
      this.port = port;
    }

    @Override
    public boolean configured() {
      return !host.isBlank();
    }

    /** The clamd "INSTREAM" command: send the bytes in length-prefixed chunks, then read one line back. */
    @Override
    public Result scan(byte[] bytes) {
      try (var socket = new Socket()) {
        socket.connect(new InetSocketAddress(host, port), 5000);
        socket.setSoTimeout(60000);
        var out = new DataOutputStream(socket.getOutputStream());
        out.write("zINSTREAM\0".getBytes(StandardCharsets.US_ASCII));
        for (int at = 0; at < bytes.length; at += 65536) {
          int n = Math.min(65536, bytes.length - at);
          out.writeInt(n);
          out.write(bytes, at, n);
        }
        out.writeInt(0);
        out.flush();
        String reply = new String(socket.getInputStream().readAllBytes(), StandardCharsets.US_ASCII).replace("\0", "").strip();
        if (reply.endsWith("OK")) return new Result("clean", "");
        if (reply.endsWith("FOUND")) return new Result("infected", signature(reply));
        return new Result("error", reply.length() > 200 ? reply.substring(0, 200) : reply);
      } catch (IOException e) {
        return new Result("error", "The virus scanner could not be reached.");
      }
    }

    private static String signature(String reply) {
      String s = reply.replaceFirst("^stream:\\s*", "").replaceFirst("\\s*FOUND$", "");
      return s.length() > 100 ? s.substring(0, 100) : s;
    }
  }
}
