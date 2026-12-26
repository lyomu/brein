import { Directory } from '@/components/people/directory';
import { parseDirectoryQuery } from '@/lib/people';

export const metadata = { title: 'Directory' };

export default async function DirectoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Directory initial={parseDirectoryQuery(await searchParams)} />;
}
