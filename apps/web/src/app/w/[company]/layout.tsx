import { notFound } from 'next/navigation';

import { companyOf } from '@/lib/company';
import { CompanyProvider } from '@/lib/nav';

/** Every company's pages, at /w/<company> (ADR 0052). The name is only a request: the API decides who may open it. */
export default async function CompanyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ company: string }> }) {
  const { company } = await params;
  if (companyOf(`/w/${company}`) !== company) notFound();
  return <CompanyProvider company={company}>{children}</CompanyProvider>;
}
