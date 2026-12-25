// Adds a lot more content on top of seed-demo.mjs, so every module has something to click through:
// org structure, calendar and meetings, wiki, CRM and procurement, service desk, HR, more projects and chat.
//   node infra/tools/seed-demo.mjs --base http://eins-demo.localhost:3000     (first)
//   node infra/tools/seed-more.mjs --base http://eins-demo.localhost:3000
// Safe to run twice: it stops if the department "Engineering" already exists.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://demo.localhost:3000');
const PASSWORD = 'demo password 2026';
const webModules = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apps/web/node_modules');

class Session {
  jar = new Map();
  constructor(email) { this.email = email; }
  raw(p, { method = 'GET', body } = {}) {
    const u = new URL(base);
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const headers = { Host: u.host, Cookie: cookie };
    if (method !== 'GET') headers['X-XSRF-TOKEN'] = decodeURIComponent(this.jar.get('XSRF-TOKEN') ?? '');
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: u.port || 80, path: p, method, headers }, res => {
        for (const c of res.headers['set-cookie'] ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); }
        const chunks = []; res.on('data', d => chunks.push(d));
        res.on('end', () => { const t = Buffer.concat(chunks).toString(); let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json: j, text: t }); });
      });
      req.on('error', reject);
      if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });
  }
  async login() {
    await this.raw('/api/v1/auth/csrf');
    const r = await this.raw('/api/v1/auth/login', { method: 'POST', body: { email: this.email, password: PASSWORD } });
    if (r.status >= 400) throw new Error(`sign-in failed for ${this.email}: ${r.status} ${r.text.slice(0, 200)}`);
    return this;
  }
  async call(method, p, body) {
    const r = await this.raw(`/api/v1${p}`, { method, body });
    if (r.status >= 400) { console.warn(`  ! ${method} ${p} -> ${r.status} ${r.text.slice(0, 160)}`); return null; }
    return r.json;
  }
  get(p) { return this.call('GET', p); }
  post(p, b = {}) { return this.call('POST', p, b); }
  put(p, b = {}) { return this.call('PUT', p, b); }
  patch(p, b) { return this.call('PATCH', p, b); }
}

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
/** An ISO instant `d` days from today at `h`:00 UTC, lasting `mins`. */
const at = (d, h, mins = 60) => {
  const s = new Date(); s.setUTCDate(s.getUTCDate() + d); s.setUTCHours(h, 0, 0, 0);
  return { startsAt: s.toISOString(), endsAt: new Date(s.getTime() + mins * 60000).toISOString() };
};
/**
 * The id of what was just made. Some endpoints answer with the record, some with a wrapper such as
 * { meeting, agenda } and some with the whole list: then `name` picks the new one by name, code or tag.
 */
const rid = (r, name, wrapper) => {
  if (Array.isArray(r)) return r.find(x => name != null && (x.name === name || x.code === name || x.tag === name))?.id;
  if (wrapper && r?.[wrapper]?.id) return r[wrapper].id;
  return r?.id;
};

const names = ['amara', 'tomas', 'priya', 'kofi', 'zainab'];
const S = {};
for (const n of names) S[n] = await new Session(`${n}@demo.example.com`).login();
const amara = S.amara;
const people = {};
for (const m of (await amara.get('/members')) ?? []) people[m.email.split('@')[0]] = m;
const id = n => people[n]?.membershipId;

if (((await amara.get('/departments')) ?? []).some(d => d.name === 'Engineering')) { console.log('Already seeded (department Engineering exists). Nothing to do.'); process.exit(0); }

// ---- organisation ---------------------------------------------------------------------------------
console.log('organisation');
const dept = {}, team = {}, loc = {};
for (const n of ['Engineering', 'Product', 'People and Operations', 'Sales and Marketing']) dept[n] = rid(await amara.post('/departments', { name: n }));
for (const [n, d] of [['Platform', 'Engineering'], ['Product Design', 'Product'], ['Customer Success', 'Sales and Marketing'], ['Growth', 'Sales and Marketing'], ['Hiring', 'People and Operations']])
  team[n] = rid(await amara.post('/teams', { name: n, departmentId: dept[d] }));
for (const [n, tz] of [['Lagos', 'Africa/Lagos'], ['London', 'Europe/London'], ['Remote', 'UTC']]) loc[n] = rid(await amara.post('/locations', { name: n, timezone: tz }));
const roster = {
  amara: ['Chief Executive', 'Product', null, 'Lagos', ['Product Design']],
  tomas: ['Product Designer', 'Product', 'amara', 'London', ['Product Design', 'Growth']],
  priya: ['Marketing Lead', 'Sales and Marketing', 'amara', 'Remote', ['Growth', 'Customer Success']],
  kofi: ['Staff Engineer', 'Engineering', 'amara', 'Lagos', ['Platform']],
  zainab: ['Head of People', 'People and Operations', 'amara', 'London', ['Hiring', 'Customer Success']],
};
for (const [n, [jobTitle, d, mgr, l, teams]] of Object.entries(roster)) {
  await amara.put(`/members/${id(n)}/profile`, { jobTitle, departmentId: dept[d], managerId: mgr ? id(mgr) : null, locationId: loc[l] });
  for (const t of teams) await amara.post(`/teams/${team[t]}/members`, { membershipId: id(n) });
}

// ---- calendar and meetings ------------------------------------------------------------------------
console.log('calendar and meetings');
await amara.post('/calendar/calendars', { kind: 'team', teamId: team.Platform, name: 'Platform' });
await amara.post('/calendar/calendars', { kind: 'department', departmentId: dept.Product, name: 'Product' });
const rooms = {};
for (const [n, c] of [['Boardroom', 12], ['Focus room', 2], ['Studio', 6]]) rooms[n] = rid(await amara.post('/calendar/rooms', { name: n, capacity: c }));
const everyone = names.filter(n => n !== 'amara').map(id);
const events = [
  ['Daily stand-up', at(1, 9, 15), { recurrence: { freq: 'daily', interval: 1, until: day(60) }, attendeeIds: everyone, location: 'Video call' }, 'amara'],
  ['All-hands', at(3, 10, 60), { roomId: rooms.Boardroom, attendeeIds: everyone, description: 'Hiring plan and launch status.' }, 'amara'],
  ['Launch readiness review', at(2, 14, 45), { roomId: rooms.Studio, attendeeIds: [id('priya'), id('kofi'), id('zainab')], description: 'Walk the launch checklist line by line.' }, 'amara'],
  ['Weekly design critique', at(4, 15, 60), { recurrence: { freq: 'weekly', interval: 1, until: day(90) }, attendeeIds: [id('amara'), id('priya')], roomId: rooms.Studio }, 'tomas'],
  ['Failover runbook walkthrough', at(5, 11, 30), { attendeeIds: [id('tomas'), id('amara')], location: 'Video call' }, 'kofi'],
  ['Interview: Senior engineer', at(6, 13, 60), { attendeeIds: [id('kofi'), id('amara')], roomId: rooms['Focus room'] }, 'zainab'],
  ['Monthly planning', at(10, 9, 120), { recurrence: { freq: 'monthly', interval: 1, until: null }, attendeeIds: everyone, roomId: rooms.Boardroom }, 'amara'],
  ['Design partner call: Northwind', at(-2, 16, 45), { attendeeIds: [id('priya'), id('tomas')], location: 'Video call' }, 'amara'],
  ['Retro: Website refresh', at(-5, 15, 60), { attendeeIds: everyone, roomId: rooms.Boardroom }, 'amara'],
  ['Team offsite', { startsAt: `${day(20)}T00:00:00Z`, endsAt: `${day(22)}T00:00:00Z` }, { allDay: true, attendeeIds: everyone, location: 'Lagos' }, 'amara'],
];
const ev = [];
for (const [title, when, extra, who] of events) {
  const e = await S[who].post('/calendar/events', { title, ...when, ...extra });
  ev.push(e);
  if (e?.id) {
    const answers = ['accepted', 'accepted', 'tentative', 'declined'];
    for (const [i, a] of (extra.attendeeIds ?? []).entries()) {
      const n = names.find(x => id(x) === a);
      if (n && n !== who) await S[n].put(`/calendar/events/${e.id}/response`, { response: answers[i % answers.length] });
    }
  }
}
// meetings on three of the events, with agenda, decisions and action items
const meet = async (e, agenda, actions, decisions) => {
  if (!e?.id) return;
  const m = await amara.post('/meetings', { eventId: e.id });
  const mid = rid(m, null, 'meeting');
  if (!mid) return;
  for (const [title, minutes, who] of agenda) await amara.post(`/meetings/${mid}/agenda`, { title, minutes, ownerId: id(who) });
  for (const [title, who, due] of actions) await amara.post(`/meetings/${mid}/actions`, { title, assigneeId: id(who), dueDate: day(due) });
  for (const [title, rationale, status] of decisions) await amara.post('/meetings/decisions', { meetingId: mid, title, rationale, status, decidedOn: day(-1) });
};
await meet(ev[2], [['Open blockers', 10, 'kofi'], ['Billing load test plan', 15, 'kofi'], ['Support readiness', 10, 'zainab'], ['Go / no-go criteria', 10, 'amara']],
  [['Share load-test results', 'kofi', 7], ['Draft launch-day comms', 'priya', 5], ['Confirm support rota', 'zainab', 4]],
  [['Launch date stays on the plan', 'Beta feedback is positive and the remaining items fit before the date.', 'decided']]);
await meet(ev[7], [['Their onboarding timeline', 15, 'priya'], ['Open questions', 20, 'tomas']],
  [['Send sandbox credentials to Northwind', 'priya', 1], ['Book follow-up call', 'tomas', 3]],
  [['Offer a sandbox before the contract closes', 'Lets them start while legal finishes.', 'decided']]);
await meet(ev[8], [['What went well', 15, 'tomas'], ['What did not', 15, 'priya'], ['Actions', 15, 'amara']],
  [['Write the redirect checklist for next time', 'kofi', 6]], []);

// ---- wiki -----------------------------------------------------------------------------------------
console.log('wiki');
const { getSchema } = await import(pathToFileURL(path.join(webModules, '@tiptap/core/dist/index.js')));
const { default: StarterKit } = await import(pathToFileURL(path.join(webModules, '@tiptap/starter-kit/dist/index.js')));
const { prosemirrorJSONToYDoc } = await import(pathToFileURL(path.join(webModules, '@tiptap/y-tiptap/dist/index.js')));
const Y = await import(pathToFileURL(path.join(webModules, 'yjs/dist/yjs.mjs')));
const schema = getSchema([StarterKit.configure({ undoRedo: false })]);
const t = (text, bold) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) });
const p = (...parts) => ({ type: 'paragraph', content: parts.map(x => (typeof x === 'string' ? t(x) : t(x.b, true))) });
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const ul = items => ({ type: 'bulletList', content: items.map(i => ({ type: 'listItem', content: [p(i)] })) });
const ol = items => ({ type: 'orderedList', attrs: { start: 1 }, content: items.map(i => ({ type: 'listItem', content: [p(i)] })) });
const text = n => (n.text ?? '') + (n.content ? n.content.map(text).join(n.type === 'doc' || n.type.endsWith('List') ? '\n' : '') : '');
const writePage = async (who, title, blocks, parentId = null, draft = false) => {
  const doc = { type: 'doc', content: blocks };
  const made = await S[who].post('/wiki/pages', { parentId, title, draft });
  if (!made?.id) return null;
  const ydoc = prosemirrorJSONToYDoc(schema, doc, 'default');
  const state = Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64');
  await S[who].post(`/wiki/pages/${made.id}/snapshot`, { state, upToSeq: 0, content: JSON.stringify(doc), text: text(doc) });
  await S[who].post(`/wiki/pages/${made.id}/versions`);
  return made.id;
};
const hb = await writePage('amara', 'Company handbook', [
  h(2, 'Welcome to eins'), p('This handbook is the single place for how we work. If something here is out of date, ', { b: 'fix it' }, ' or leave a comment.'),
  h(2, 'How we work'), ul(['We write things down. Decisions live in the wiki, not in chat.', 'Projects have one owner and a target date.', 'Meetings have an agenda, or they get cancelled.', 'Ask in the channel first, then message a person.']),
  h(2, 'Where to find things'), ol(['Projects and tasks: Work', 'Policies and guides: this wiki', 'Time off and requests: Operations', 'Questions: #general']),
]);
if (hb) {
  await writePage('zainab', 'Working hours and time off', [h(2, 'Hours'), p('Core hours are 10:00 to 15:00 in your own time zone. Outside those, work when it suits you and your team.'), h(2, 'Leave'), ul(['25 days of annual leave plus public holidays', '10 days of sick leave', 'Request leave in Operations; your manager decides within two working days']), p({ b: 'Tip: ' }, 'Put long leave in the team calendar early.')], hb);
  await writePage('zainab', 'Expenses and purchasing', [h(2, 'Spending money'), ul(['Under 100: just buy it and submit the expense.', '100 to 1,000: raise a purchase order.', 'Over 1,000: purchase order plus a second approver.']), p('Always attach a receipt or invoice.')], hb);
  await writePage('amara', 'Security basics', [h(2, 'Everyone'), ul(['Use a password manager.', 'Turn on two-factor sign-in for the workspace.', 'Report a lost laptop to Kofi the same day.']), h(2, 'Incidents'), p('If you think something is wrong, say so in #engineering and tag Kofi. Nobody gets blamed for raising a concern.')], hb);
}
const eng = await writePage('kofi', 'Engineering', [h(1, 'Engineering'), p('Runbooks, designs and decisions for the platform team.')]);
if (eng) {
  await writePage('kofi', 'Database failover runbook', [h(2, 'When to use this'), p('The primary database is down or unreachable for more than two minutes.'), h(2, 'Steps'), ol(['Confirm the outage in the status dashboard.', 'Page the on-call engineer.', 'Promote the standby to primary.', 'Point the API at the new primary and restart it.', 'Check the audit log and a test sign-in.', 'Write up the incident within one day.']), h(2, 'After'), p('Rebuild a new standby and run a restore drill from the latest backup.')], eng);
  await writePage('tomas', 'API conventions', [h(2, 'Naming'), ul(['Plural nouns for collections: /projects, /tasks', 'Verbs only for actions: /tasks/{id}/complete', 'Dates as ISO 8601, money as integer cents']), h(2, 'Errors'), p('Every error returns a code, a title and a short, human message.')], eng);
  await writePage('kofi', 'Postmortem: Outlook sign-up emails', [h(2, 'What happened'), p('Sign-up emails to Outlook addresses were bounced for three days.'), h(2, 'Cause'), p('A missing reverse DNS record on the new mail server.'), h(2, 'Fix'), ul(['Added the record', 'Added an alert on bounce rate above 2 percent', 'Sent a recovery email to affected people'])], eng);
}
const prod = await writePage('tomas', 'Product', [h(1, 'Product'), p('Specs, research and launch plans.')]);
if (prod) {
  await writePage('priya', 'Launch plan 2027', [h(2, 'Goal'), p('Ship v2 to every customer and sign ten design partners.'), h(2, 'Timeline'), ul(['Beta with design partners', 'Public launch', 'Post-launch review after two weeks']), h(2, 'Messaging'), p({ b: 'One line: ' }, 'Your company knowledge, finally in one place.')], prod);
  await writePage('tomas', 'Design principles', [h(2, 'Quiet by default'), p('The interface should stay out of the way. Colour is for meaning.'), h(2, 'Everything has an empty state'), p('Every screen explains itself when it has no data and offers the next step.')], prod);
  await writePage('amara', 'Pricing options (draft)', [h(2, 'Open question'), p('Per seat or per workspace? Compare both against the three design partner conversations.')], prod, true);
}
await writePage('zainab', 'Interview guide', [h(2, 'Before'), p('Read the scorecard and the candidate profile.'), h(2, 'Questions'), ul(['Tell me about a project you are proud of.', 'Describe a disagreement and how it ended.', 'What would you change about how we work?']), h(2, 'After'), p('Fill in your scorecard within one hour, before you talk to anyone else.')]);

// ---- CRM and procurement --------------------------------------------------------------------------
console.log('business');
const cc = {};
for (const [code, name, who] of [['ENG', 'Engineering', 'kofi'], ['MKT', 'Marketing', 'priya'], ['PPL', 'People', 'zainab']]) cc[code] = rid(await amara.post('/business/cost-centres', { code, name, ownerId: id(who) }), code);
const vendors = {};
for (const [n, e] of [['CloudHost Ltd', 'billing@cloudhost.example.com'], ['PrintWorks', 'orders@printworks.example.com'], ['Brightside Recruiting', 'hello@brightside.example.com'], ['DeskSpace Co', 'accounts@deskspace.example.com']]) vendors[n] = rid(await amara.post('/business/vendors', { name: n, contactEmail: e, notes: 'Preferred supplier.' }), n);
const orders = [
  ['kofi', 'CloudHost Ltd', 'ENG', 'Read replica and extra storage, 12 months', 480000, true],
  ['priya', 'PrintWorks', 'MKT', 'Launch event banners and flyers', 85000, true],
  ['zainab', 'Brightside Recruiting', 'PPL', 'Job board package for four roles', 220000, null],
  ['tomas', 'DeskSpace Co', 'PPL', 'Standing desks for the London team', 640000, false],
  ['kofi', 'CloudHost Ltd', 'ENG', 'Staging environment', 120000, null],
];
const po = [];
for (const [who, v, c, description, amountCents, approve] of orders) {
  const o = await S[who].post('/business/orders', { vendorId: vendors[v], costCentreId: cc[c], description, amountCents });
  po.push(o);
  if (o?.id && approve !== null) await amara.post(`/business/orders/${o.id}/decision`, { approve, note: approve ? 'Approved.' : 'Over budget this quarter, please resubmit in Q2.' });
}
if (po[0]?.id) await amara.post('/business/invoices', { vendorId: vendors['CloudHost Ltd'], poId: po[0].id, number: 'CH-2027-0114', amountCents: 480000, dueOn: day(14) });
if (po[1]?.id) await amara.post('/business/invoices', { vendorId: vendors.PrintWorks, poId: po[1].id, number: 'PW-8841', amountCents: 85000, dueOn: day(-3) });
await amara.post('/business/invoices', { vendorId: vendors['DeskSpace Co'], number: 'DS-310', amountCents: 39900, dueOn: day(30) });
const customers = {};
for (const [n, w] of [['Northwind Traders', 'https://northwind.example.com'], ['Contoso Health', 'https://contoso-health.example.com'], ['Fabrikam Logistics', 'https://fabrikam.example.com'], ['Tailspin Toys', null]]) customers[n] = rid(await amara.post('/business/crm/customers', { name: n, website: w }));
for (const [n, c, e, s] of [['Dele Adeyemi', 'Adeyemi Foods', 'dele@adeyemifoods.example.com', 'Conference'], ['Sara Whitfield', 'Whitfield & Co', 'sara@whitfield.example.com', 'Website'], ['Jonas Berg', 'Berg Logistics', 'jonas@berg.example.com', 'Referral'], ['Mina Park', 'Parkside Studio', 'mina@parkside.example.com', 'Website'], ['Chidi Okeke', 'Okeke Retail', 'chidi@okeke.example.com', 'Outbound']]) {
  const l = await amara.post('/business/crm/leads', { name: n, company: c, email: e, source: s });
  if (n === 'Jonas Berg' && l?.id) await amara.post(`/business/crm/leads/${l.id}/convert`, {});
}
for (const [c, n, amountCents, close] of [['Northwind Traders', 'Northwind design partnership', 1200000, 20], ['Contoso Health', 'Contoso annual plan', 3600000, 45], ['Fabrikam Logistics', 'Fabrikam pilot', 900000, 10], ['Tailspin Toys', 'Tailspin team plan', 450000, 70]])
  await amara.post('/business/crm/opportunities', { customerId: customers[c], name: n, amountCents, expectedClose: day(close) });

// ---- service desk, HR, assets, budgets ------------------------------------------------------------
console.log('operations');
const forms = {};
for (const [name, category, description, fields, sla] of [
  ['IT help', 'it', 'Something broken or something you need.', [{ key: 'what', label: 'What do you need?', type: 'text', required: true, options: [] }, { key: 'urgency', label: 'Urgency', type: 'select', required: true, options: ['Low', 'Normal', 'Blocking'] }], 8],
  ['Equipment request', 'procurement', 'Laptop, monitor, chair or anything else.', [{ key: 'item', label: 'Item', type: 'text', required: true, options: [] }, { key: 'needed', label: 'Needed by', type: 'date', required: false, options: [] }], 48],
  ['HR question', 'hr', 'Pay, contracts, benefits.', [{ key: 'question', label: 'Your question', type: 'text', required: true, options: [] }], 24],
]) forms[name] = rid(await amara.post('/operations/forms', { name, category, description, fields, slaHours: sla, handlerTeamId: null, published: true }));
const reqs = [];
for (const [who, f, data] of [['tomas', 'IT help', { what: 'Cannot connect to the VPN', urgency: 'Blocking' }], ['priya', 'Equipment request', { item: 'External monitor', needed: day(14) }], ['kofi', 'IT help', { what: 'New YubiKey', urgency: 'Low' }], ['zainab', 'HR question', { question: 'How does carry-over of leave work?' }]]) {
  const r = await S[who].post(`/operations/forms/${forms[f]}/submit`, { data });
  reqs.push(r);
}
if (reqs[0]?.id) { await amara.patch(`/operations/requests/${reqs[0].id}`, { status: 'in_progress', assigneeId: id('kofi') }); await amara.post(`/operations/requests/${reqs[0].id}/comments`, { body: 'Looking at it now. Can you try the new profile I just sent?' }); }
if (reqs[2]?.id) await amara.patch(`/operations/requests/${reqs[2].id}`, { status: 'resolved', assigneeId: id('kofi') });
await amara.post('/operations/lifecycle', { personId: id('tomas'), kind: 'onboarding', startDate: day(-3) });
await amara.post('/operations/lifecycle', { personId: id('priya'), kind: 'offboarding', startDate: day(40) });
const lt = {};
for (const [n, d] of [['Annual leave', 25], ['Sick leave', 10], ['Parental leave', 90]]) lt[n] = rid(await amara.post('/operations/leave/types', { name: n, daysPerYear: d }), n);
const leave = [];
for (const [who, t2, from, to, reason] of [['tomas', 'Annual leave', 12, 16, 'Family trip'], ['priya', 'Annual leave', 30, 40, 'Holiday'], ['kofi', 'Sick leave', -4, -3, 'Flu'], ['zainab', 'Annual leave', 5, 6, null]]) leave.push(await S[who].post('/operations/leave', { typeId: lt[t2], from: day(from), to: day(to), reason }));
if (leave[0]?.id) await amara.post(`/operations/leave/${leave[0].id}/decision`, { approve: true, note: 'Enjoy.' });
if (leave[2]?.id) await amara.post(`/operations/leave/${leave[2].id}/decision`, { approve: true });
const cycle = await amara.post('/operations/reviews/cycles', { name: 'H1 review', startsOn: day(-10), endsOn: day(30) });
if (cycle) {
  for (const n of names) for (const r of (await S[n].get('/operations/reviews')) ?? []) if (r?.id && r.reviewerId === id(n) && !r.submitted) await S[n].post(`/operations/reviews/${r.id}`, { rating: 3 + (r.id.charCodeAt(0) % 3), notes: 'Strong half. Keep going.' });
}
await amara.post('/operations/one-on-ones', { reportId: id('kofi'), scheduledFor: day(2), agenda: 'Replica rollout; on-call load.' });
await amara.post('/operations/one-on-ones', { reportId: id('tomas'), scheduledFor: day(4), agenda: 'Design system roadmap.' });
const assets = [];
for (const [name, tag, category, cost] of [['MacBook Pro 14"', 'AST-001', 'Laptop', 220000], ['MacBook Pro 14"', 'AST-002', 'Laptop', 220000], ['Dell 27" monitor', 'AST-010', 'Monitor', 38000], ['Standing desk', 'AST-020', 'Furniture', 64000]])
  assets.push(rid(await amara.post('/operations/assets', { name, tag, category, purchasedOn: day(-120), costCents: cost }), tag));
for (const [i, who] of [[0, 'kofi'], [1, 'tomas'], [2, 'priya']]) if (assets[i]) await amara.put(`/operations/assets/${assets[i]}`, { personId: id(who), status: 'in_use' });
for (const [name, vendor, seats, renews, cost, users] of [['Figma', 'Figma', 5, 60, 90000, ['tomas', 'priya']], ['GitHub Team', 'GitHub', 10, 20, 48000, ['kofi', 'tomas']], ['Google Workspace', 'Google', 8, 200, 120000, names]]) {
  const l = rid(await amara.post('/operations/licences', { name, vendor, seats, renewsOn: day(renews), costCents: cost }), name);
  if (l) for (const u of users) await amara.post(`/operations/licences/${l}/seats`, { personId: id(u) });
}
const budgets = {};
for (const [name, d, amountCents, who] of [['Engineering 2027', 'Engineering', 12000000, 'kofi'], ['Marketing 2027', 'Sales and Marketing', 6000000, 'priya'], ['People 2027', 'People and Operations', 4000000, 'zainab']])
  budgets[name] = rid(await amara.post('/operations/budgets', { name, departmentId: dept[d], year: 2027, amountCents, ownerId: id(who) }), name);
const exp = [];
for (const [who, b, amountCents, category, description] of [['kofi', 'Engineering 2027', 24500, 'Software', 'Monitoring subscription'], ['priya', 'Marketing 2027', 180000, 'Events', 'Conference stand deposit'], ['zainab', 'People 2027', 36000, 'Recruiting', 'Job board credit'], ['tomas', 'Engineering 2027', 9800, 'Travel', 'Train to London office']])
  exp.push(await S[who].post('/operations/expenses', { budgetId: budgets[b], amountCents, category, description }));
if (exp[0]?.id) { await amara.post(`/operations/expenses/${exp[0].id}/decision`, { approve: true }); await amara.post(`/operations/expenses/${exp[0].id}/paid`, {}); }
if (exp[1]?.id) await amara.post(`/operations/expenses/${exp[1].id}/decision`, { approve: true });
if (exp[3]?.id) await amara.post(`/operations/expenses/${exp[3].id}/decision`, { approve: false, note: 'Please book the cheaper fare.' });

// ---- another project, with a spread of dates and statuses -----------------------------------------
console.log('more work');
const cs = await amara.post('/work/projects', { key: 'CSX', name: 'Customer success programme', description: 'Make the first 90 days with us great: onboarding, health scores and a proper escalation path.', startDate: day(-20), targetDate: day(90), labels: ['customers'], workspaceAccess: 'editor' });
const csid = rid(cs);
if (csid) {
  const ms = rid(await amara.post(`/work/projects/${csid}/milestones`, { name: 'Onboarding playbook live', dueDate: day(21) }));
  const rows = [
    ['Map the first 90 days', 'done', 3, 'zainab', -12], ['Define customer health score', 'in_progress', 3, 'priya', 3], ['Build onboarding checklist template', 'in_progress', 2, 'zainab', 6],
    ['Weekly check-in script', 'in_review', 2, 'priya', 2], ['Escalation path and on-call cover', 'todo', 4, 'kofi', 9], ['Customer survey, first draft', 'todo', 2, 'tomas', 11],
    ['Renewal reminders in the CRM', 'todo', 2, 'priya', -2], ['Quarterly business review template', 'backlog', 1, 'amara', 40], ['Customer advisory board shortlist', 'backlog', 1, 'amara', 55],
    ['Fix: onboarding email links expire too early', 'in_progress', 4, 'kofi', -1], ['Record how-to videos', 'backlog', 1, 'tomas', 60], ['Translate help centre intro', 'backlog', 1, null, 70],
  ];
  const tid = [];
  for (const [title, status, priority, who, due] of rows) {
    const x = await amara.post(`/work/projects/${csid}/tasks`, { title, status, priority, assigneeId: who ? id(who) : null, dueDate: day(due), description: `${title}.\n\nPart of **Customer success programme**.` });
    tid.push(x?.id);
    if (x?.id && ms && due < 25) await amara.patch(`/work/tasks/${x.id}`, { milestoneId: ms });
  }
  for (const [i, who, body] of [[1, 'kofi', 'I can export the usage numbers weekly if that helps.'], [1, 'amara', 'Yes please. Start with logins and tasks created.'], [3, 'zainab', 'Tested on two accounts. Wording is friendlier now.'], [9, 'priya', 'Three customers hit this today. Bumped to urgent.']])
    if (tid[i]) await S[who].post(`/work/tasks/${tid[i]}/comments`, { body });
  await amara.post(`/work/projects/${csid}/risks`, { title: 'No owner for escalations after hours', likelihood: 3, impact: 2, mitigation: 'Agree a rota with engineering.', ownerId: id('zainab') });
  await amara.post(`/work/projects/${csid}/status-reports`, { health: 'off_track', summary: 'Escalation path is not agreed and a bug is hurting onboarding. Pulling Kofi in this week.' });
}

// ---- more chat ------------------------------------------------------------------------------------
console.log('chat');
const convo = [
  ['random', 'Off-topic. Be kind.', [['tomas', 'Anyone tried the new coffee place near the London office?'], ['zainab', 'Yes. The flat white is excellent.'], ['kofi', 'Sharing a photo from the Lagos meet-up soon.'], ['priya', 'Friday playlist thread, go.']]],
  ['design', 'Design reviews and feedback.', [['tomas', 'First pass of the empty states is up for review.'], ['priya', 'Love the tone. The Goals one could be shorter.'], ['amara', 'Agree. Shipping Monday if nobody objects.'], ['tomas', 'Trimmed. Thanks both.']]],
  ['hiring', 'Open roles and candidates.', [['zainab', 'Four roles are open. Job descriptions are in the wiki soon.'], ['amara', 'Please add scorecards before the first interview.'], ['zainab', 'Done: see the Interview guide page.'], ['kofi', 'I can take the technical interviews on Tuesdays.']]],
  ['support', 'Customer questions and fixes.', [['zainab', 'Two customers asked for CSV export of tasks.'], ['kofi', 'Logged. I will look after the launch.'], ['priya', 'Macros for the top 20 questions are drafted.']]],
];
for (const [name, topic, msgs] of convo) {
  const ch = await amara.post('/chat/channels', { name, topic });
  if (!ch?.id) continue;
  const joined = new Set(['amara']);
  for (const [who, body] of msgs) {
    if (!joined.has(who)) { await S[who].post(`/chat/channels/${ch.id}/join`); joined.add(who); }
    await S[who].post(`/chat/channels/${ch.id}/messages`, { body });
  }
}

console.log('done. Sign in at', base, 'as amara@demo.example.com /', PASSWORD);
