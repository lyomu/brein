'use client';

/*
 * Next's links and router, with the company kept in the address (ADR 0052). Code inside the app links to
 * /work/tasks; on acme's pages that becomes /w/acme/work/tasks. usePathname answers without the company, so
 * "is this link the current page" checks keep working. Everything else still comes from next/navigation.
 */
import NextLink from 'next/link';
import { usePathname as useNextPathname, useRouter as useNextRouter } from 'next/navigation';
import { type ComponentProps, createContext, forwardRef, useContext, useMemo } from 'react';

import { type Area, companyPath, withoutCompany } from './company';

/*
 * The company comes from the /w/[company] layout rather than from reading the address, so the server and the browser
 * render the same links, and components rendered outside a company (tests, the gallery) link as written.
 */
const CompanyContext = createContext<{ company: string; area: Area } | null>(null);

/** The company these pages show, and whether to a member (w) or to a Company Brain support session (s). */
export function CompanyProvider({ company, area = 'w', children }: { company: string; area?: Area; children: React.ReactNode }) {
  const value = useMemo(() => ({ company, area }), [company, area]);
  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}

/** The company the current page belongs to; null outside a company's pages. */
export function useCompany(): string | null {
  return useContext(CompanyContext)?.company ?? null;
}

/** A page of the current company: /work -> /w/acme/work (or /s/acme/work); unchanged outside a company. */
function usePlace() {
  const place = useContext(CompanyContext);
  return useMemo(() => (href: string) => (place ? companyPath(place.company, href, place.area) : href), [place]);
}

/** The current path without the company: /w/acme/work/tasks -> /work/tasks. */
export function usePathname(): string {
  return withoutCompany(useNextPathname() ?? '/');
}

/** The router, adding the company to paths inside the app. */
export function useRouter() {
  const router = useNextRouter();
  const to = usePlace();
  return useMemo(() => {
    return {
      ...router,
      // Options are passed on only when given, so the call is the same as next/navigation's.
      push: (href: string, ...options: [Parameters<typeof router.push>[1]?]) => router.push(to(href), ...options),
      replace: (href: string, ...options: [Parameters<typeof router.replace>[1]?]) => router.replace(to(href), ...options),
      prefetch: (href: string, ...options: [Parameters<typeof router.prefetch>[1]?]) => router.prefetch(to(href), ...options),
    };
  }, [router, to]);
}

type LinkProps = ComponentProps<typeof NextLink>;

/** next/link, adding the company to paths inside the app. */
const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ href, ...rest }, ref) {
  const place = usePlace();
  const to = typeof href === 'string' ? place(href) : href.pathname ? { ...href, pathname: place(href.pathname) } : href;
  return <NextLink ref={ref} href={to} {...rest} />;
});

export default Link;
export { Link };
