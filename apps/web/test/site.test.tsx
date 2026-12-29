import { fireEvent, render, screen } from '@testing-library/react';

import { signInUrl, WorkspaceSignIn } from '@/marketing/components/workspace-sign-in';
import { SiteShell } from '@/marketing/components/site-shell';
import { modules } from '@/marketing/content';
import { FaqPage, HowItWorksPage, LandingPage, ModulePage, PrivacyPage, SecurityPage } from '@/marketing/pages';
import { axeViolations } from '../../../packages/design-system/test/axe';

/** The public site (ADR 0051): every page reads well to assistive technology and leads to sign-up. */

const pages: [string, React.ReactNode][] = [
  ['landing', <LandingPage key="l" />],
  ['how it works', <HowItWorksPage key="h" />],
  ['security', <SecurityPage key="s" />],
  ['faq', <FaqPage key="f" />],
  ['privacy', <PrivacyPage key="p" />],
  ...modules.map((m): [string, React.ReactNode] => [`product/${m.slug}`, <ModulePage key={m.slug} module={m} />]),
];

describe('public site', () => {
  it.each(pages)('%s has one main heading and no accessibility violations', async (_name, page) => {
    const { container } = render(<SiteShell>{page}</SiteShell>);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('offers sign-up from the landing page, and pricing from the catalogue', () => {
    render(<SiteShell><LandingPage /></SiteShell>);
    const signUps = screen.getAllByRole('link', { name: 'Create your workspace' });
    expect(signUps.length).toBeGreaterThan(2);
    for (const link of signUps) expect(link.getAttribute('href')).toBe('/start');
    for (const plan of ['Team', 'Business', 'Enterprise']) expect(screen.getByRole('heading', { name: plan })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Talk to us' }).getAttribute('href')).toMatch(/^mailto:/);
  });

  it('links every module to its own page', () => {
    render(<SiteShell><LandingPage /></SiteShell>);
    for (const m of modules) {
      expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === `/product/${m.slug}`)).toBe(true);
    }
  });

  it('only sends sign-in to a workspace address on our own domain', () => {
    const at = { protocol: 'http:', port: '3000' };
    expect(signInUrl(' Acme ', at)).toBe('http://app.localhost:3000/signin?next=%2Fw%2Facme');
    expect(signInUrl('acme', { protocol: 'https:', port: '' })).toBe('https://app.localhost/signin?next=%2Fw%2Facme');
    for (const bad of ['evil.com/x', 'a.b', '-acme', 'acme-', '', 'https://evil.com', '//evil.com']) expect(signInUrl(bad, at)).toBeNull();

    render(<WorkspaceSignIn id="t" />);
    fireEvent.change(screen.getByLabelText('Your workspace’s address'), { target: { value: 'evil.com/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to sign in' }));
    expect(screen.getByText(/letters, numbers and dashes/)).toBeInTheDocument();
  });
});
