import { AssetsPage } from '@/components/operations/assets-page';

export const metadata = { title: 'Finance' };

export default function Page() {
  return <AssetsPage initialTab="finance" />;
}
