/*
 * Receives the browser's Content-Security-Policy violation reports and writes one short line per
 * report to the server log, so a trial run in report-only mode shows what enforcing would break.
 * No cookies, no storage; the body is capped and only a few fields are kept.
 */
export async function POST(request: Request) {
  const text = (await request.text()).slice(0, 4096);
  try {
    const body = JSON.parse(text) as Record<string, Record<string, unknown>>;
    const r = body['csp-report'] ?? {};
    const pick = (k: string) => String(r[k] ?? '').slice(0, 200);
    console.warn(`[csp] ${pick('violated-directive')} blocked ${pick('blocked-uri')} on ${pick('document-uri')}`);
  } catch {
    // not a report; ignore
  }
  return new Response(null, { status: 204 });
}
