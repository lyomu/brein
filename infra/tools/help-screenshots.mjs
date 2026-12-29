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
  await page.waitForURL((u) => u.pathname.startsWith('/w/'), { timeout: 20000 });
} catch {
  console.error(`Couldn't sign in to ${APP} as ${EMAIL}. Is the demo seeded and the API running?`);
  await browser.close();
  process.exit(1);
}

const results = [];
for (const [key, spec] of chosen) {
  await page.goto(`${APP}/w/${COMPANY}${spec.path}`);
  await page.waitForLoadState('networkidle');
  for (const [selector, value] of Object.entries(spec.fill ?? {})) await page.locator(selector).first().fill(value);
  if (spec.press) {
    await page.locator(spec.press).first().click();
    await page.waitForLoadState('networkidle');
  }
  const target = page.locator(spec.highlight).first();
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`${key}: nothing to outline at ${spec.highlight}`);

  // The outline and the step number sit over the page, so the page itself is unchanged.
  await page.evaluate(
    ({ box, step }) => {
      const x = box.x + window.scrollX;
      const y = box.y + window.scrollY;
      const ring = document.createElement('div');
      ring.dataset.helpMark = '';
      Object.assign(ring.style, {
        position: 'absolute', left: `${x - 4}px`, top: `${y - 4}px`, width: `${box.width + 8}px`, height: `${box.height + 8}px`,
        border: '3px solid #e5484d', borderRadius: '8px', zIndex: '2147483646', pointerEvents: 'none',
      });
      const badge = document.createElement('div');
      badge.dataset.helpMark = '';
      badge.textContent = String(step);
      Object.assign(badge.style, {
        position: 'absolute', left: `${Math.max(0, x - 18)}px`, top: `${Math.max(0, y - 18)}px`, width: '26px', height: '26px',
        borderRadius: '50%', background: '#e5484d', color: '#fff', font: '600 14px/26px system-ui, sans-serif', textAlign: 'center',
        zIndex: '2147483647', pointerEvents: 'none',
      });
      document.body.append(ring, badge);
    },
    { box, step: spec.step },
  );

  const options = { type: 'png', animations: 'disabled', caret: 'hide', mask: [page.locator(SECRET)], maskColor: '#3a3f47' };
  const buf = spec.area ? await page.locator(spec.area).first().screenshot(options) : await page.screenshot(options);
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
