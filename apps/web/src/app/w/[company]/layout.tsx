import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { companyOf } from '@/lib/company';
import { CompanyProvider } from '@/lib/nav';
import { AREA_HEADER } from '@/lib/host';

/**
 * Every company's pages, at /w/<company> (ADR 0052). The name is only a request: the API decides who may open it.
 * A Company Brain support session sees the same pages at /s/<company>; the proxy marks those requests, and links on
 * them stay under /s/ so its own cookie goes with them (point 9).
 */
export default async function CompanyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ company: string }> }) {
  const { company } = await params;
  if (companyOf(`/w/${company}`) !== company) notFound();
  const area = (await headers()).get(AREA_HEADER) === 's' ? 's' : 'w';
  return (
    <CompanyProvider company={company} area={area}>
      {children}
    </CompanyProvider>
  );
}
