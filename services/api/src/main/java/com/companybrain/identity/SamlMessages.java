package com.companybrain.identity;

import com.companybrain.shared.ApiException;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.zip.Deflater;
import javax.xml.XMLConstants;
import javax.xml.crypto.dsig.CanonicalizationMethod;
import javax.xml.crypto.dsig.Reference;
import javax.xml.crypto.dsig.Transform;
import javax.xml.crypto.dsig.XMLSignature;
import javax.xml.crypto.dsig.XMLSignatureFactory;
import javax.xml.crypto.dsig.dom.DOMValidateContext;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * SAML 2.0 for single sign-on (ADR 0033), with the JDK's own XML signature support and no SAML library. We send an
 * unsigned AuthnRequest by the HTTP-Redirect binding and take the answer by HTTP-POST. The answer is believed only when:
 * the XML has no DTD; it holds exactly one assertion and no encrypted one; every ID in it is unique; the response or the
 * assertion carries an enveloped signature over itself, made by one of the provider's certificates, with nothing but the
 * enveloped and canonicalisation transforms; and the issuer, audience, recipient, request id and time window all match.
 * Data is read only from the assertion that was checked.
 */
final class SamlMessages {
  static final String PROTOCOL = "urn:oasis:names:tc:SAML:2.0:protocol";
  static final String ASSERTION = "urn:oasis:names:tc:SAML:2.0:assertion";
  static final String METADATA = "urn:oasis:names:tc:SAML:2.0:metadata";
  static final String REDIRECT = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect";
  static final String POST = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST";
  private static final String BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer";
  private static final String SUCCESS = "urn:oasis:names:tc:SAML:2.0:status:Success";
  private static final Duration SKEW = Duration.ofMinutes(3);
  private static final int MAX_RESPONSE_CHARS = 512 * 1024;
  private static final Set<String> TRANSFORMS = Set.of(Transform.ENVELOPED, CanonicalizationMethod.EXCLUSIVE, CanonicalizationMethod.EXCLUSIVE_WITH_COMMENTS,
      CanonicalizationMethod.INCLUSIVE);

  static final List<String> EMAIL_ATTRIBUTES = List.of("email", "mail", "emailaddress", "Email", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
      "urn:oid:0.9.2342.19200300.100.1.3", "user.email");
  static final List<String> NAME_ATTRIBUTES = List.of("displayName", "displayname", "name", "http://schemas.microsoft.com/identity/claims/displayname",
      "urn:oid:2.16.840.1.113730.3.1.241", "cn");
  static final List<String> GIVEN_ATTRIBUTES = List.of("givenName", "firstName", "first_name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname",
      "urn:oid:2.5.4.42");
  static final List<String> SURNAME_ATTRIBUTES = List.of("sn", "surname", "lastName", "last_name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname",
      "urn:oid:2.5.4.4");
  static final List<String> GROUP_ATTRIBUTES = List.of("groups", "Groups", "memberOf", "http://schemas.microsoft.com/ws/2008/06/identity/claims/groups",
      "http://schemas.xmlsoap.org/claims/Group", "urn:oid:1.3.6.1.4.1.5923.1.5.1.1");

  private SamlMessages() {}

  // ---- parsing safely -----------------------------------------------------------------------------------

  static Document parse(byte[] xml) {
    try {
      var f = DocumentBuilderFactory.newInstance();
      f.setNamespaceAware(true);
      f.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
      f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
      f.setFeature("http://xml.org/sax/features/external-general-entities", false);
      f.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
      f.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
      f.setXIncludeAware(false);
      f.setExpandEntityReferences(false);
      f.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
      f.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
      DocumentBuilder b = f.newDocumentBuilder();
      b.setErrorHandler(null);
      return b.parse(new ByteArrayInputStream(xml));
    } catch (Exception e) {
      throw untrusted();
    }
  }

  private static List<Element> children(Element parent, String ns, String local) {
    var out = new ArrayList<Element>();
    for (Node n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
      if (n instanceof Element e && ns.equals(e.getNamespaceURI()) && local.equals(e.getLocalName())) out.add(e);
    }
    return out;
  }

  private static Element child(Element parent, String ns, String local) {
    var list = children(parent, ns, local);
    return list.isEmpty() ? null : list.getFirst();
  }

  private static String text(Element e) {
    return e == null ? "" : e.getTextContent().strip();
  }

  // ---- certificates and metadata -------------------------------------------------------------------------

  static X509Certificate certificate(String base64OrPem) {
    String b64 = base64OrPem.replaceAll("-----(BEGIN|END) CERTIFICATE-----", "").replaceAll("\\s", "");
    try {
      return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(Base64.getDecoder().decode(b64)));
    } catch (CertificateException | IllegalArgumentException e) {
      throw ApiException.badRequest("bad_certificate", "That isn't a certificate we can read. Paste the provider's X.509 signing certificate.");
    }
  }

  /** Normalises a certificate to base64 DER on one line, for storing. */
  static String encoded(X509Certificate c) {
    try {
      return Base64.getEncoder().encodeToString(c.getEncoded());
    } catch (java.security.cert.CertificateEncodingException e) {
      throw new IllegalStateException(e);
    }
  }

  record IdpMetadata(String entityId, String ssoUrl, List<String> certificates) {}

  /** Reads a provider's metadata: its entity id, its HTTP-Redirect sign-in address and its signing certificates. */
  static IdpMetadata metadata(String xml) {
    Document doc;
    try {
      doc = parse(xml.strip().getBytes(StandardCharsets.UTF_8));
    } catch (ApiException e) {
      throw badMetadata();
    }
    NodeList entities = doc.getElementsByTagNameNS(METADATA, "EntityDescriptor");
    for (int i = 0; i < entities.getLength(); i++) {
      Element entity = (Element) entities.item(i);
      Element idp = child(entity, METADATA, "IDPSSODescriptor");
      if (idp == null) continue;
      String sso = children(idp, METADATA, "SingleSignOnService").stream().filter(s -> REDIRECT.equals(s.getAttribute("Binding")))
          .map(s -> s.getAttribute("Location")).filter(l -> l.startsWith("https://") || l.startsWith("http://localhost")).findFirst().orElse("");
      if (sso.isEmpty()) throw ApiException.badRequest("bad_metadata", "The provider's metadata has no HTTP-Redirect sign-in address.");
      var certs = new LinkedHashSet<String>();
      for (Element kd : children(idp, METADATA, "KeyDescriptor")) {
        String use = kd.getAttribute("use");
        if (!use.isEmpty() && !"signing".equals(use)) continue;
        NodeList x509 = kd.getElementsByTagNameNS(XMLSignature.XMLNS, "X509Certificate");
        for (int j = 0; j < x509.getLength(); j++) certs.add(encoded(certificate(x509.item(j).getTextContent())));
      }
      if (certs.isEmpty()) throw ApiException.badRequest("bad_metadata", "The provider's metadata has no signing certificate.");
      String id = entity.getAttribute("entityID").strip();
      if (id.isEmpty()) throw badMetadata();
      return new IdpMetadata(id, sso, List.copyOf(certs));
    }
    throw badMetadata();
  }

  private static ApiException badMetadata() {
    return ApiException.badRequest("bad_metadata", "That doesn't look like a SAML identity provider's metadata.");
  }

  /** Our own metadata, for the provider: who we are, where answers go, and that we want signed assertions with an email. */
  static String spMetadata(String entityId, String acsUrl) {
    return """
        <?xml version="1.0" encoding="UTF-8"?>
        <md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="%s">
          <md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
            <md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat>
            <md:AssertionConsumerService Binding="%s" Location="%s" index="0" isDefault="true"/>
          </md:SPSSODescriptor>
        </md:EntityDescriptor>
        """.formatted(attr(entityId), POST, attr(acsUrl));
  }

  // ---- the request --------------------------------------------------------------------------------------

  /** The provider address to send the browser to, carrying a deflated AuthnRequest and our state. */
  static String requestUrl(String ssoUrl, String requestId, String spEntityId, String acsUrl, String relayState, Instant now) {
    String xml = "<samlp:AuthnRequest xmlns:samlp=\"" + PROTOCOL + "\" xmlns:saml=\"" + ASSERTION + "\" ID=\"" + attr(requestId) + "\" Version=\"2.0\""
        + " IssueInstant=\"" + now.truncatedTo(java.time.temporal.ChronoUnit.SECONDS) + "\" Destination=\"" + attr(ssoUrl) + "\""
        + " AssertionConsumerServiceURL=\"" + attr(acsUrl) + "\" ProtocolBinding=\"" + POST + "\">"
        + "<saml:Issuer>" + attr(spEntityId) + "</saml:Issuer>"
        + "<samlp:NameIDPolicy Format=\"urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress\" AllowCreate=\"true\"/>"
        + "</samlp:AuthnRequest>";
    var deflater = new Deflater(Deflater.DEFLATED, true);
    deflater.setInput(xml.getBytes(StandardCharsets.UTF_8));
    deflater.finish();
    var out = new ByteArrayOutputStream();
    byte[] buf = new byte[4096];
    while (!deflater.finished()) out.write(buf, 0, deflater.deflate(buf));
    deflater.end();
    String encoded = Base64.getEncoder().encodeToString(out.toByteArray());
    return ssoUrl + (ssoUrl.contains("?") ? "&" : "?") + "SAMLRequest=" + URLEncoder.encode(encoded, StandardCharsets.UTF_8)
        + "&RelayState=" + URLEncoder.encode(relayState, StandardCharsets.UTF_8);
  }

  private static String attr(String v) {
    return v.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
  }

  // ---- the answer ---------------------------------------------------------------------------------------

  /** Checks a base64 SAMLResponse from the provider and returns who signed in. */
  static OidcTokens.Claims verify(String samlResponse, List<String> certificates, String idpEntityId, String spEntityId, String acsUrl, String requestId, Instant now) {
    if (samlResponse == null || samlResponse.isBlank() || samlResponse.length() > MAX_RESPONSE_CHARS) throw untrusted();
    byte[] raw;
    try {
      raw = Base64.getMimeDecoder().decode(samlResponse);
    } catch (IllegalArgumentException e) {
      throw untrusted();
    }
    Document doc = parse(raw);
    Element response = doc.getDocumentElement();
    if (!PROTOCOL.equals(response.getNamespaceURI()) || !"Response".equals(response.getLocalName())) throw untrusted();
    String destination = response.getAttribute("Destination");
    if (!destination.isEmpty() && !destination.equals(acsUrl)) throw untrusted();
    if (!requestId.equals(response.getAttribute("InResponseTo"))) throw untrusted();
    Element status = child(response, PROTOCOL, "Status");
    Element code = status == null ? null : child(status, PROTOCOL, "StatusCode");
    if (code == null || !SUCCESS.equals(code.getAttribute("Value"))) throw ApiException.unauthorized("The sign-in provider turned the sign-in down.");
    if (doc.getElementsByTagNameNS(ASSERTION, "EncryptedAssertion").getLength() > 0) {
      throw ApiException.unauthorized("The provider encrypted the assertion. Turn assertion encryption off for Company Brain; the connection is already TLS.");
    }
    if (doc.getElementsByTagNameNS(ASSERTION, "Assertion").getLength() != 1) throw untrusted();
    var assertions = children(response, ASSERTION, "Assertion");
    if (assertions.size() != 1) throw untrusted();
    Element assertion = assertions.getFirst();

    markIds(doc);
    var certs = certificates.stream().map(SamlMessages::certificate).toList();
    boolean responseSigned = signed(response, certs);
    boolean assertionSigned = signed(assertion, certs);
    if (!responseSigned && !assertionSigned) throw untrusted();

    if (!idpEntityId.equals(text(child(assertion, ASSERTION, "Issuer")))) throw untrusted();
    Element conditions = child(assertion, ASSERTION, "Conditions");
    if (conditions == null) throw untrusted();
    if (!within(conditions.getAttribute("NotBefore"), conditions.getAttribute("NotOnOrAfter"), now)) throw ApiException.unauthorized("The sign-in took too long. Start again.");
    boolean audience = children(conditions, ASSERTION, "AudienceRestriction").stream()
        .flatMap(r -> children(r, ASSERTION, "Audience").stream()).anyMatch(a -> spEntityId.equals(text(a)));
    if (!audience) throw untrusted();

    Element subject = child(assertion, ASSERTION, "Subject");
    if (subject == null) throw untrusted();
    boolean confirmed = false;
    for (Element sc : children(subject, ASSERTION, "SubjectConfirmation")) {
      if (!BEARER.equals(sc.getAttribute("Method"))) continue;
      Element data = child(sc, ASSERTION, "SubjectConfirmationData");
      if (data == null || !acsUrl.equals(data.getAttribute("Recipient"))) continue;
      String inResponseTo = data.getAttribute("InResponseTo");
      if (!inResponseTo.isEmpty() && !inResponseTo.equals(requestId)) continue;
      if (data.getAttribute("NotOnOrAfter").isEmpty() || !within(data.getAttribute("NotBefore"), data.getAttribute("NotOnOrAfter"), now)) continue;
      confirmed = true;
    }
    if (!confirmed) throw untrusted();

    String nameId = text(child(subject, ASSERTION, "NameID"));
    var attributes = new java.util.HashMap<String, List<String>>();
    for (Element statement : children(assertion, ASSERTION, "AttributeStatement")) {
      for (Element a : children(statement, ASSERTION, "Attribute")) {
        var values = children(a, ASSERTION, "AttributeValue").stream().map(SamlMessages::text).filter(v -> !v.isEmpty()).toList();
        attributes.merge(a.getAttribute("Name"), values, (x, y) -> { var all = new ArrayList<>(x); all.addAll(y); return all; });
        if (!a.getAttribute("FriendlyName").isEmpty()) attributes.putIfAbsent(a.getAttribute("FriendlyName"), values);
      }
    }
    String email = first(attributes, EMAIL_ATTRIBUTES);
    if (email.isEmpty() && nameId.contains("@")) email = nameId;
    if (!email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw ApiException.unauthorized("The sign-in provider didn't send an email address. Map the email attribute for Company Brain.");
    String name = first(attributes, NAME_ATTRIBUTES);
    if (name.isEmpty() || name.contains("@")) {
      String full = (first(attributes, GIVEN_ATTRIBUTES) + " " + first(attributes, SURNAME_ATTRIBUTES)).strip();
      if (!full.isEmpty()) name = full;
    }
    var groups = new LinkedHashSet<String>();
    for (String key : GROUP_ATTRIBUTES) groups.addAll(attributes.getOrDefault(key, List.of()));
    return new OidcTokens.Claims(email.toLowerCase(Locale.ROOT), name, nameId, List.copyOf(groups));
  }

  private static String first(java.util.Map<String, List<String>> attributes, List<String> keys) {
    for (String k : keys) {
      var v = attributes.get(k);
      if (v != null && !v.isEmpty()) return v.getFirst();
    }
    return "";
  }

  private static boolean within(String notBefore, String notOnOrAfter, Instant now) {
    try {
      if (!notBefore.isEmpty() && Instant.parse(notBefore).minus(SKEW).isAfter(now)) return false;
      return notOnOrAfter.isEmpty() || Instant.parse(notOnOrAfter).plus(SKEW).isAfter(now);
    } catch (DateTimeParseException e) {
      return false;
    }
  }

  /** Every element's ID becomes an XML ID, so a signature reference can point at it; a repeated ID is a wrapping attempt. */
  private static void markIds(Document doc) {
    Set<String> seen = new HashSet<>();
    NodeList all = doc.getElementsByTagNameNS("*", "*");
    for (int i = 0; i < all.getLength(); i++) {
      Element e = (Element) all.item(i);
      if (e.hasAttributeNS(null, "ID")) {
        if (!seen.add(e.getAttributeNS(null, "ID"))) throw untrusted();
        e.setIdAttributeNS(null, "ID", true);
      }
    }
  }

  /**
   * Whether {@code element} carries a valid enveloped signature over itself. No signature: false. A signature that
   * doesn't check out, or that covers anything else: refused outright.
   */
  private static boolean signed(Element element, List<X509Certificate> certs) {
    var sigs = children(element, XMLSignature.XMLNS, "Signature");
    if (sigs.isEmpty()) return false;
    if (sigs.size() > 1) throw untrusted();
    String id = element.getAttributeNS(null, "ID");
    if (id.isEmpty()) throw untrusted();
    var factory = XMLSignatureFactory.getInstance("DOM");
    for (X509Certificate cert : certs) {
      try {
        cert.checkValidity();
      } catch (CertificateException e) {
        continue; // an expired certificate proves nothing
      }
      try {
        var ctx = new DOMValidateContext(cert.getPublicKey(), sigs.getFirst());
        ctx.setProperty("org.jcp.xml.dsig.secureValidation", Boolean.TRUE);
        XMLSignature sig = factory.unmarshalXMLSignature(ctx);
        List<?> refs = sig.getSignedInfo().getReferences();
        if (refs.size() != 1) throw untrusted();
        Reference ref = (Reference) refs.getFirst();
        if (!("#" + id).equals(ref.getURI())) throw untrusted();
        for (Object t : ref.getTransforms()) {
          if (!TRANSFORMS.contains(((Transform) t).getAlgorithm())) throw untrusted();
        }
        if (sig.validate(ctx)) return true;
      } catch (ApiException e) {
        throw e;
      } catch (Exception e) {
        // try the next certificate
      }
    }
    throw untrusted();
  }

  static ApiException untrusted() {
    return ApiException.unauthorized("The sign-in provider's answer could not be trusted.");
  }
}
