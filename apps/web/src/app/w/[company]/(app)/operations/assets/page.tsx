import { AssetsPage } from '@/components/operations/assets-page';

export const metadata = { title: 'Assets' };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <AssetsPage tab={(await searchParams).tab} />;
}
