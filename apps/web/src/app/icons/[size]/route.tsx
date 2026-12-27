import { ImageResponse } from 'next/og';

/** App icons for the home screen, drawn here so no image files are kept: 192, 512, maskable (extra margin) and Apple's 180. */
const SIZES: Record<string, { px: number; inset: number; radius: number }> = {
  '192': { px: 192, inset: 0, radius: 0.22 },
  '512': { px: 512, inset: 0, radius: 0.22 },
  maskable: { px: 512, inset: 0.1, radius: 0 },
  apple: { px: 180, inset: 0, radius: 0 },
};

export const dynamic = 'force-static';

export function generateStaticParams() {
  return Object.keys(SIZES).map((size) => ({ size }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const spec = SIZES[(await params).size];
  if (!spec) return new Response('Not found', { status: 404 });
  const { px, inset, radius } = spec;
  const mark = Math.round(px * (1 - inset * 2) * 0.56);
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#2563eb',
          borderRadius: Math.round(px * radius),
        }}
      >
        {/* Three linked nodes: the company's knowledge, connected. */}
        <svg width={mark} height={mark} viewBox="0 0 24 24" fill="none">
          <path d="M7 7.5 L17 7.5 M7 7.5 L12 17 M17 7.5 L12 17" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="7" cy="7.5" r="3" fill="#ffffff" />
          <circle cx="17" cy="7.5" r="3" fill="#ffffff" />
          <circle cx="12" cy="17" r="3" fill="#ffffff" />
        </svg>
      </div>
    ),
    { width: px, height: px },
  );
}
