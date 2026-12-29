'use client';

/*
 * Next's links and router, with the company kept in the address (ADR 0052). Code inside the app links to
 * /work/tasks; on acme's pages that becomes /w/acme/work/tasks. usePathname answers without the company, so
 * "is this link the current page" checks keep working. Everything else still comes from next/navigation.
 */
import NextLink from 'next/link';
import { usePathname as useNextPathname, useRouter as useNextRouter } from 'next/navigation';
import { type ComponentProps, createContext, forwardRef, useContext, useMemo } from 'react';

import { companyPath, withoutCompany } from './company';

/*
 * The company comes from the /w/[company] layout rather than from reading the address, so the server and the browser
 * render the same links, and components rendered outside a company (tests, the gallery) link as written.
 */
const CompanyContext = createContext<string | null>(null);

export function CompanyProvider({ company, children }: { company: string; children: React.ReactNode }) {
  return <CompanyContext.Provider value={company}>{children}</CompanyContext.Provider>;
}

/** The company the current page belongs to; null outside a company's pages. */
export function useCompany(): string | null {
  return useContext(CompanyContext);
}

/** The current path without the company: /w/acme/work/tasks -> /work/tasks. */
export function usePathname(): string {
  return withoutCompany(useNextPathname() ?? '/');
}

/** The router, adding the company to paths inside the app. */
export function useRouter() {
  const router = useNextRouter();
  const company = useCompany();
  return useMemo(() => {
    const to = (href: string) => (company ? companyPath(company, href) : href);
    return {
      ...router,
      // Options are passed on only when given, so the call is the same as next/navigation's.
      push: (href: string, ...options: [Parameters<typeof router.push>[1]?]) => router.push(to(href), ...options),
      replace: (href: string, ...options: [Parameters<typeof router.replace>[1]?]) => router.replace(to(href), ...options),
      prefetch: (href: string, ...options: [Parameters<typeof router.prefetch>[1]?]) => router.prefetch(to(href), ...options),
    };
  }, [router, company]);
}

type LinkProps = ComponentProps<typeof NextLink>;

/** next/link, adding the company to paths inside the app. */
const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link({ href, ...rest }, ref) {
  const company = useCompany();
  let to = href;
  if (company) {
    if (typeof href === 'string') to = companyPath(company, href);
    else if (href.pathname) to = { ...href, pathname: companyPath(company, href.pathname) };
  }
  return <NextLink ref={ref} href={to} {...rest} />;
});

export default Link;
export { Link };
