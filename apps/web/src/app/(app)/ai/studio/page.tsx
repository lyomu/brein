import { StudioPage } from '@/components/studio/studio-page';

export const metadata = { title: 'Studio' };

type Props = { searchParams: Promise<{ draft?: string }> };

/** `?draft=<root id>` opens one of your drafts; Work → Drafts links here. */
export default async function Page({ searchParams }: Props) {
  const { draft } = await searchParams;
  return <StudioPage draft={draft} />;
}
