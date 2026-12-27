/* Single sign-on (OIDC or SAML), verified domains and SCIM provisioning (ADR 0033). Types come from the API's OpenAPI document. */
import type { Schema } from '@company-brain/api-client';

import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/access');

export type SsoConfig = Schema<'Config'>;
export type SsoChange = Schema<'ConfigChange'>;
export type SsoDomain = Schema<'SsoDomain'>;
export type SsoTestResult = Schema<'TestResult'>;
export type GroupRole = Schema<'GroupRole'>;
export type SsoPreset = 'okta' | 'entra' | 'google' | 'onelogin' | 'jumpcloud' | 'keycloak' | 'generic';
export type SsoProtocol = 'oidc' | 'saml';
export interface ScimToken { id: string; label: string; createdAt: string; lastUsed: string | null; revoked: boolean }

export const getSso = () => preview<SsoConfig | null>(null, () => call<SsoConfig>('GET', '/sso').catch(() => null));
export const saveSso = (c: SsoChange) => call<SsoConfig>('PUT', '/sso', c);
export const removeSso = () => call<void>('DELETE', '/sso');

/** Starts a test sign-in: go to the returned address; the provider sends you back to /admin/sso?test=<id>. */
export const startSsoTest = () => call<{ url: string }>('POST', '/sso/test', {});
export const getSsoTest = (id: string) => call<SsoTestResult>('GET', `/sso/tests/${id}`);

export const addCertificate = (certificate: string) => call<SsoConfig>('POST', '/sso/certificates', { certificate });
export const removeCertificate = (fingerprint: string) => call<SsoConfig>('DELETE', `/sso/certificates/${encodeURIComponent(fingerprint)}`);

export const getDomains = () => preview<SsoDomain[]>([], async () => asList<SsoDomain>(await call('GET', '/sso/domains')));
export const addDomain = (domain: string) => call<SsoDomain>('POST', '/sso/domains', { domain });
export const verifyDomain = (domain: string) => call<SsoDomain>('POST', `/sso/domains/${encodeURIComponent(domain)}/verify`, {});
export const removeDomain = (domain: string) => call<void>('DELETE', `/sso/domains/${encodeURIComponent(domain)}`);

export const getTokens = () => preview<ScimToken[]>([], async () => asList<ScimToken>(await call('GET', '/scim-tokens').catch(() => [])));
export const makeToken = (label: string) => call<{ id: string; label: string; token: string }>('POST', '/scim-tokens', { label });
export const revokeToken = (id: string) => call<void>('DELETE', `/scim-tokens/${id}`);

/** The providers we give step-by-step setup for. Each says which protocol it starts on and what to do in its console. */
export const PRESETS: { key: SsoPreset; name: string; protocol: SsoProtocol; steps: Record<SsoProtocol, string[]> }[] = [
  {
    key: 'okta', name: 'Okta', protocol: 'saml', steps: {
      saml: ['In the Okta admin console, open Applications → Create App Integration → SAML 2.0.', 'Set Single sign-on URL to the ACS address and Audience URI to the entity id below. Name ID format: EmailAddress.', 'Assign the app to people, then copy the Metadata URL from its Sign On tab into step 2.'],
      oidc: ['In the Okta admin console, open Applications → Create App Integration → OIDC, Web Application.', 'Add the redirect address below as a sign-in redirect URI.', 'Copy your Okta domain (https://your-org.okta.com), the client id and the client secret into step 2.'],
    },
  },
  {
    key: 'entra', name: 'Microsoft Entra ID', protocol: 'saml', steps: {
      saml: ['In the Entra admin centre, open Enterprise applications → New application → Create your own application → SAML.', 'Under Basic SAML Configuration set Identifier to the entity id and Reply URL to the ACS address below.', 'Copy the App Federation Metadata Url into step 2. To send groups, add a group claim under Attributes & Claims.'],
      oidc: ['In the Entra admin centre, open App registrations → New registration, type Web.', 'Add the redirect address below, then make a client secret under Certificates & secrets.', 'The issuer is https://login.microsoftonline.com/<tenant id>/v2.0.'],
    },
  },
  {
    key: 'google', name: 'Google Workspace', protocol: 'saml', steps: {
      saml: ['In the Google Admin console, open Apps → Web and mobile apps → Add app → Add custom SAML app.', 'Download the IdP metadata and paste it into step 2.', 'On the next screen set ACS URL and Entity ID from below, Name ID format EMAIL, then turn the app on for your organisation.'],
      oidc: ['In Google Cloud console, open APIs & Services → Credentials → Create OAuth client ID, type Web application.', 'Add the redirect address below.', 'The issuer is https://accounts.google.com.'],
    },
  },
  {
    key: 'onelogin', name: 'OneLogin', protocol: 'saml', steps: {
      saml: ['In OneLogin, open Applications → Add App → SAML Custom Connector (Advanced).', 'Set Audience to the entity id, and ACS URL and Recipient to the ACS address below.', 'Copy the Issuer URL from the SSO tab into step 2 as the metadata address.'],
      oidc: ['In OneLogin, open Applications → Add App → OpenId Connect (OIDC).', 'Add the redirect address below.', 'The issuer is https://<subdomain>.onelogin.com/oidc/2.'],
    },
  },
  {
    key: 'jumpcloud', name: 'JumpCloud', protocol: 'saml', steps: {
      saml: ['In JumpCloud, open SSO Applications → Add New Application → Custom Application → SAML.', 'Set SP Entity ID and ACS URL from below, and SAMLSubject NameID to email.', 'Export the metadata and paste it into step 2.'],
      oidc: ['In JumpCloud, open SSO Applications → Add New Application → Custom Application → OIDC.', 'Add the redirect address below.', 'The issuer is https://oauth.id.jumpcloud.com/.'],
    },
  },
  {
    key: 'keycloak', name: 'Keycloak', protocol: 'oidc', steps: {
      oidc: ['In Keycloak, open your realm → Clients → Create client, type OpenID Connect, with client authentication on.', 'Add the redirect address below as a valid redirect URI.', 'The issuer is https://<host>/realms/<realm>; the secret is on the client’s Credentials tab.'],
      saml: ['In Keycloak, open your realm → Clients → Create client, type SAML, client id = the entity id below.', 'Set the ACS address below as the Assertion Consumer Service POST binding URL.', 'Paste https://<host>/realms/<realm>/protocol/saml/descriptor into step 2 as the metadata address.'],
    },
  },
  {
    key: 'generic', name: 'Another provider', protocol: 'saml', steps: {
      saml: ['Create a SAML 2.0 application in your provider.', 'Give it the entity id and ACS address below (HTTP-POST), and send the email address as the Name ID or an email attribute.', 'Paste its metadata, its metadata address, or its entity id, sign-in address and signing certificate into step 2.'],
      oidc: ['Create an OpenID Connect web application in your provider.', 'Add the redirect address below.', 'Enter its issuer address, client id and client secret in step 2.'],
    },
  },
];
