import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Base64;

/**
 * Vendor tool for self-hosted licences (ADR 0034). Run it with plain Java, no build needed:
 *   java LicenceTool.java keys  vendor-private.key vendor-public.key
 *   java LicenceTool.java sign  vendor-private.key "Northwind Ltd" 50 2027-06-30T23:59:59Z
 * Keep the private key off every customer install. The public key goes in the install's LICENCE_PUBLIC_KEY.
 */
public class LicenceTool {
  public static void main(String[] a) throws Exception {
    if (a.length == 3 && a[0].equals("keys")) {
      KeyPair kp = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
      Files.writeString(Path.of(a[1]), Base64.getEncoder().encodeToString(kp.getPrivate().getEncoded()));
      Files.writeString(Path.of(a[2]), Base64.getEncoder().encodeToString(kp.getPublic().getEncoded()));
      System.out.println("Wrote " + a[1] + " (keep secret) and " + a[2] + " (goes in LICENCE_PUBLIC_KEY).");
    } else if (a.length == 5 && a[0].equals("sign")) {
      var key = KeyFactory.getInstance("Ed25519").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(Files.readString(Path.of(a[1])).strip())));
      java.time.Instant.parse(a[4]);
      Integer.parseInt(a[3]);
      String json = "{\"customer\":\"" + a[2].replace("\\", "\\\\").replace("\"", "\\\"") + "\",\"seats\":" + a[3] + ",\"expires\":\"" + a[4] + "\"}";
      var s = Signature.getInstance("Ed25519");
      s.initSign(key);
      byte[] payload = json.getBytes(StandardCharsets.UTF_8);
      s.update(payload);
      var b = Base64.getUrlEncoder().withoutPadding();
      System.out.println(b.encodeToString(payload) + "." + b.encodeToString(s.sign()));
    } else {
      System.err.println("Usage: keys <private-file> <public-file> | sign <private-file> <customer> <seats> <expires-iso>");
      System.exit(2);
    }
  }
}
