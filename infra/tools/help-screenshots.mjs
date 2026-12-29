#!/usr/bin/env node
/*
 * Takes the help centre's pictures (HC-2). Signs in to the demo workspace, opens each page that
 * apps/web/src/help/pictures.json names, types demo values, hides anything secret, outlines and numbers the control
 * for the step, and saves a small PNG under apps/web/public/help/. Then lists which pictures are new, changed or the same.
 *
 * Pictures come out the same each run: fixed window, light theme, UTC, a fixed clock, no animation, the demo company only.
 *
 *   node infra/tools/help-screenshots.mjs [--app http://app.localhost:3000] [--company demo] [--only en/mail-setup-link]
 *
 * Needs the web app and API running with the demo seeded (infra/tools/seed-demo.mjs), and Edge or Chrome installed
 * (HELP_BROWSER=chrome to use Chrome). Sign-in uses the demo account; HELP_EMAIL and HELP_PASSWORD override it.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WEB = join(ROOT, 'apps', 'web');
// playwright-core is a development package of the web app; no browser is downloaded, the installed one is used.
const { chromium } = createRequire(join(WEB, 'package.json'))('playwright-core');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const APP = (args.app ?? 'http://app.localhost:3000').replace(/\/$/, '');
const COMPANY = args.company ?? 'demo';
const EMAIL = process.env.HELP_EMAIL ?? 'amara@demo.example.com';
const PASSWORD = process.env.HELP_PASSWORD ?? 'demo password 2026';
const CLOCK = new Date('2026-12-29T10:00:00Z');
const VIEWPORT = { width: 1280, height: 800 };

/** Never in a picture, even in the demo: passwords, keys, tokens and anything marked secret. */
const SECRET = 'input[type=password], [data-secret], [data-help-mask], input[name*=key i], input[name*=token i], input[id*=secret i]';

const specs = JSON.parse(readFileSync(join(WEB, 'src', 'help', 'pictures.json'), 'utf8'));
const chosen = Object.entries(specs).filter(([key]) => !args.only || key === args.only);
if (chosen.length === 0) {
  console.error(args.only ? `No picture called ${args.only} in pictures.json.` : 'pictures.json lists no pictures.');
  process.exit(1);
}

const hash = (buf) => createHash('sha256').update(buf).digest('hex');

const browser = await chromium.launch({ channel: process.env.HELP_BROWSER ?? 'msedge', headless: true });
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 1,
  colorScheme: 'light',
  reducedMotion: 'reduce',
  locale: 'en-GB',
  timezoneId: 'UTC',
});
await context.addInitScript(() => localStorage.setItem('theme', 'light'));
const page = await context.newPage();
await page.clock.setFixedTime(CLOCK);

// Sign in once; the session cookie carries to every picture.
await page.goto(`${APP}/signin`);
await page.locator('#email').fill(EMAIL);
await page.locator('#password').fill(PASSWORD);
await page.locator('form button[type=submit]').first().click();
try {
  // Someone in more than one company chooses one first; the script always opens the demo company.
  const chooser = page.getByText(`/w/${COMPANY}`, { exact: true });
  await Promise.race([page.waitForURL((u) => u.pathname.startsWith('/w/'), { timeout: 20000 }), chooser.waitFor({ timeout: 20000 })]);
  if (!new URL(page.url()).pathname.startsWith('/w/')) await chooser.click();
  await page.waitForURL((u) => u.pathname.startsWith(`/w/${COMPANY}`), { timeout: 20000 });
} catch {
  console.error(`Couldn't sign in to ${APP} as ${EMAIL}. Is the demo seeded and the API running?`);
  await browser.close();
  process.exit(1);
}

const results = [];
for (const [key, spec] of chosen) {
  await page.goto(`${APP}/w/${COMPANY}${spec.path}`);
  await page.waitForLoadState('networkidle');
  // The development server's badge isn't part of the product.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  for (const [selector, value] of Object.entries(spec.fill ?? {})) await page.locator(selector).first().fill(value);
  if (spec.press) {
    await page.locator(spec.press).first().click();
    await page.waitForLoadState('networkidle');
  }
  // No caret or focus ring left from typing.
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  // The app scrolls inner panels, not the page, so everything below works in window positions: bring the area and
  // the control into view, then mark and cut without scrolling again.
  const area = spec.area ? page.locator(spec.area).first() : null;
  if (area) await area.scrollIntoViewIfNeeded();
  const target = page.locator(spec.highlight).first();
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`${key}: nothing to outline at ${spec.highlight}`);

  // The outline and the step number sit over the page, so the page itself is unchanged.
  await page.evaluate(
    ({ box, step }) => {
      const mark = (style) => {
        const n = document.createElement('div');
        n.dataset.helpMark = '';
        Object.assign(n.style, { position: 'fixed', pointerEvents: 'none', zIndex: '2147483647' }, style);
        document.body.append(n);
        return n;
      };
      mark({
        left: `${box.x - 5}px`, top: `${box.y - 5}px`, width: `${box.width + 10}px`, height: `${box.height + 10}px`,
        border: '3px solid #e5484d', borderRadius: '8px', boxSizing: 'border-box',
      });
      mark({
        left: `${Math.max(2, box.x - 18)}px`, top: `${Math.max(2, box.y - 18)}px`, width: '26px', height: '26px', borderRadius: '50%',
        background: '#e5484d', color: '#fff', font: '600 14px/26px system-ui, sans-serif', textAlign: 'center',
      }).textContent = String(step);
    },
    { box, step: spec.step },
  );

  // An area keeps a margin, so the marks at its edge are never cut off.
  let clip;
  if (area) {
    const a = await area.boundingBox();
    const pad = 24;
    const x = Math.max(0, Math.min(a.x, box.x) - pad);
    const y = Math.max(0, Math.min(a.y, box.y) - pad);
    clip = {
      x, y,
      width: Math.min(VIEWPORT.width, Math.max(a.x + a.width, box.x + box.width) + pad) - x,
      height: Math.min(VIEWPORT.height, Math.max(a.y + a.height, box.y + box.height) + pad) - y,
    };
  }
  const buf = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', mask: [page.locator(SECRET)], maskColor: '#3a3f47', clip });
  await page.evaluate(() => document.querySelectorAll('[data-help-mark]').forEach((n) => n.remove()));

  const [lang, ...name] = key.split('/');
  const file = join(WEB, 'public', 'help', lang, `${name.join('/')}.png`);
  mkdirSync(dirname(file), { recursive: true });
  const before = existsSync(file) ? hash(readFileSync(file)) : null;
  const state = before === null ? 'new' : before === hash(buf) ? 'same' : 'changed';
  if (state !== 'same') writeFileSync(file, buf);
  results.push({ key, state, kb: Math.round(statSync(file).size / 1024) });
}
await browser.close();

const total = results.reduce((n, r) => n + r.kb, 0);
for (const r of results) console.log(`${r.state.padEnd(8)}${r.key}  (${r.kb} KB)`);
const changed = results.filter((r) => r.state !== 'same').length;
console.log(`\n${results.length} pictures, ${changed} new or changed, ${total} KB in all.`);
