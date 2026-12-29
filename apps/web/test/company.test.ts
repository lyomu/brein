import { apiUrl, companyOf, companyPath, placeOf, withoutCompany } from '@/lib/company';

/** The shared address (ADR 0052): code writes paths without the company, and these helpers put it in. */
describe('company addresses', () => {
  it('reads the company and area from a path, and only a valid name', () => {
    expect(placeOf('/w/acme/work')).toEqual({ area: 'w', company: 'acme' });
    expect(placeOf('/s/acme')).toEqual({ area: 's', company: 'acme' });
    expect(companyOf('/w/ACME/work')).toBeNull();
    expect(companyOf('/w/-acme')).toBeNull();
    expect(companyOf('/work')).toBeNull();
    expect(withoutCompany('/w/acme/work/tasks')).toBe('/work/tasks');
    expect(withoutCompany('/s/acme')).toBe('/');
    expect(withoutCompany('/signin')).toBe('/signin');
  });

  it('puts the company in front of its own pages only', () => {
    expect(companyPath('acme', '/work')).toBe('/w/acme/work');
    expect(companyPath('acme', '/')).toBe('/w/acme');
    expect(companyPath('acme', '/?tab=1')).toBe('/w/acme?tab=1');
    expect(companyPath('acme', '/work', 's')).toBe('/s/acme/work');
    expect(companyPath('acme', '/support/enter?ended=1', 's')).toBe('/s/acme/support/enter?ended=1');
    for (const outside of ['/signin', '/w/other/x', '/s/other', '/api/v1/x', 'https://example.com', '//evil.example', '/forgot-password']) {
      expect(companyPath('acme', outside)).toBe(outside);
    }
  });

  it('sends company calls under the company, and account calls without it', () => {
    expect(apiUrl('/api/v1/files/1', 'acme', 'w')).toBe('/api/v1/w/acme/files/1');
    expect(apiUrl('/api/v1/work/projects', 'acme', 's')).toBe('/api/v1/s/acme/work/projects');
    expect(apiUrl('/api/v1/support/enter', 'acme', 's')).toBe('/api/v1/s/acme/support/enter');
    expect(apiUrl('/api/v1/auth/password/reset', 'acme', 'w')).toBe('/api/v1/w/acme/auth/password/reset');
    expect(apiUrl('/api/v1/public/events/t', 'acme', 'w')).toBe('/api/v1/w/acme/public/events/t');
    for (const account of ['/api/v1/auth/login', '/api/v1/auth/account', '/api/v1/auth/open', '/api/v1/auth/mfa/verify', '/api/v1/public/terms']) {
      expect(apiUrl(account, 'acme', 'w')).toBe(account);
    }
    expect(apiUrl('/api/v1/w/other/files/1', 'acme', 'w')).toBe('/api/v1/w/other/files/1');
    expect(apiUrl('/api/v1/files/1', null, 'w')).toBe('/api/v1/files/1');
  });
});
