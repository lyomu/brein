import { AssetPage } from '@/components/operations/asset-page';

export const metadata = { title: 'Asset' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <AssetPage id={(await params).id} />;
}
