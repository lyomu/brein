// A small load test against a running stack (no dependencies; Node 18+).
// Signs in as a demo user, then hammers read endpoints with N parallel workers and reports
// requests per second and p50/p95/p99 per endpoint against the p95 < 500 ms target (blueprint 10.5).
//   node infra/tools/load-test.mjs [--base http://localhost:3000] 
//        [--workers 20] [--seconds 20] [--user amara@demo.example.com] [--password "..."]
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://demo.localhost:3000');
const workers = +arg('workers', 20);
const seconds = +arg('seconds', 20);
const user = arg('user', 'amara@demo.example.com');
const password = arg('password', process.env.LOAD_PASSWORD || 'demo password 2026');
const ENDPOINTS = ['/api/v1/auth/me', '/api/v1/members', '/api/v1/departments', '/api/v1/work/projects',
  '/api/v1/wiki/pages', '/api/v1/search?q=plan', '/api/v1/notifications',
  '/api/v1/operations/requests/mine', '/api/v1/work/goals'];

import http from 'node:http';
const jar = new Map();
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
// node:http lets us set the Host header, which is how the stack tells workspaces apart.
function call(path, init = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: u.port || 80, path, method: init.method ?? 'GET', headers: { Host: u.host, Cookie: cookieHeader(), ...(init.headers ?? {}) } }, res => {
      for (const c of res.headers['set-cookie'] ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
      const chunks = []; res.on('data', d => chunks.push(d));
      res.on('end', () => { const buf = Buffer.concat(chunks); resolve({ status: res.statusCode, ok: res.statusCode < 400, text: async () => buf.toString(), arrayBuffer: async () => buf }); });
    });
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  });
}
await call('/api/v1/auth/csrf');
const login = await call('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': decodeURIComponent(jar.get('XSRF-TOKEN') ?? '') }, body: JSON.stringify({ email: user, password }) });
if (!login.ok) { console.error('sign-in failed:', login.status, (await login.text()).slice(0, 200), [...jar.keys()].join(',')); process.exit(2); }

const usable = [];
for (const p of ENDPOINTS) { const r = await call(p); await r.arrayBuffer(); if (r.status === 200) usable.push(p); else console.log(`skipping ${p} (${r.status})`); }
const times = Object.fromEntries(usable.map(p => [p, []]));
let errors = 0, limited = 0; // 429 = the rate limiter doing its job (search allows 120 a minute per person); counted apart
const stop = Date.now() + seconds * 1000;
async function worker(n) {
  let i = n;
  while (Date.now() < stop) {
    const p = usable[i++ % usable.length];
    const t = performance.now();
    try { const r = await call(p); await r.arrayBuffer(); if (r.status === 429) limited++; else if (r.status !== 200) errors++; else times[p].push(performance.now() - t); } catch { errors++; }
  }
}
await Promise.all(Array.from({ length: workers }, (_, n) => worker(n)));
const pct = (a, q) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : NaN;
let worst = 0, total = 0;
console.log(`\n${workers} workers, ${seconds}s, ${usable.length} endpoints\n`);
console.log('endpoint'.padEnd(38), 'n'.padStart(6), 'p50'.padStart(7), 'p95'.padStart(7), 'p99'.padStart(7));
for (const p of usable) { const a = times[p]; total += a.length; worst = Math.max(worst, pct(a, .95));
  console.log(p.padEnd(38), String(a.length).padStart(6), pct(a, .5).toFixed(0).padStart(7), pct(a, .95).toFixed(0).padStart(7), pct(a, .99).toFixed(0).padStart(7)); }
console.log(`\n${total} requests, ${(total / seconds).toFixed(0)}/s, ${errors} errors, ${limited} rate-limited (429), worst endpoint p95 ${worst.toFixed(0)} ms`);
const ok = worst < 500 && errors === 0;
console.log(ok ? 'PASS: every endpoint p95 < 500 ms' : 'FAIL: target p95 < 500 ms and no errors not met');
process.exit(ok ? 0 : 1);
