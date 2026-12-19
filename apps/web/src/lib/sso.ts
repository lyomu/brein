/* Single sign-on and SCIM provisioning settings. Shapes mirror services/api identity/Sso and Scim. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/access');

export interface SsoConfig {
  issuer: string; clientId: string; hasSecret: boolean; allowedDomains: string[]; provisionNewPeople: boolean; defaultRole: string;
  enabled: boolean; enforced: boolean; redirectUri: string; scimBaseUrl: string;
}
export interface ScimToken { id: string; label: string; createdAt: string; lastUsed: string | null; revoked: boolean }

export const getSso = () => preview<SsoConfig | null>(null, () => call<SsoConfig>('GET', '/sso').catch(() => null));
export const saveSso = (c: { issuer: string; clientId: string; clientSecret?: string; allowedDomains: string[]; provisionNewPeople: boolean; defaultRole: string; enabled: boolean; enforced: boolean }) =>
  call<SsoConfig>('PUT', '/sso', c);
export const removeSso = () => call<void>('DELETE', '/sso');
export const getTokens = () => preview<ScimToken[]>([], async () => asList<ScimToken>(await call('GET', '/scim-tokens').catch(() => [])));
export const makeToken = (label: string) => call<{ id: string; label: string; token: string }>('POST', '/scim-tokens', { label });
export const revokeToken = (id: string) => call<void>('DELETE', `/scim-tokens/${id}`);
