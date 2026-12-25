// Adds data for the newer screens on top of seed-demo.mjs and seed-more.mjs: the portfolio's projects,
// deal stages, contracts, customer contacts, history and follow-ups, assigned assets and licence seats,
// task estimates, more meetings and decisions, direct messages and workflows, and CRM products and quotes.
//   node infra/tools/seed-extra.mjs --base http://eins-demo.localhost:3000
// Safe to run twice: products and quotes are added only where missing, and the rest
// stops if Northwind Traders already has a contact.
import http from 'node:http';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://demo.localhost:3000');
const PASSWORD = 'demo password 2026';

class Session {
  jar = new Map();
  constructor(email) { this.email = email; }
  raw(p, { method = 'GET', body } = {}) {
    const u = new URL(base);
    const headers = { Host: u.host, Cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') };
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
const ago = (days, h = 10) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - days); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };
const list = r => (Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []);
const byName = (r, name) => list(r).find(x => x.name === name || x.code === name || x.tag === name || x.title === name);

const names = ['amara', 'tomas', 'priya', 'kofi', 'zainab'];
const S = {};
for (const n of names) S[n] = await new Session(`${n}@demo.example.com`).login();
const amara = S.amara;
const people = {};
for (const m of list(await amara.get('/members'))) people[m.email.split('@')[0]] = m;
const id = n => people[n]?.membershipId;

const customers = list(await amara.get('/business/crm/customers'));
const customer = n => customers.find(c => c.name === n)?.id;
if (!customer('Northwind Traders')) { console.log('Run seed-demo.mjs and seed-more.mjs first.'); process.exit(1); }

// ---- products and quotes (also added to a stack seeded before quotes existed) -------------------------
// Each product is added unless one has its name, and each quote unless its deal already has one with its title.
{
  let catalogue = list(await amara.get('/business/crm/products'));
  for (const [name, code, unitPriceCents, description] of [
    ['Workspace seat (yearly)', 'SEAT-Y', 14400, 'One person, billed yearly.'],
    ['Onboarding package', 'ONB', 250000, 'Set-up, data import and two training sessions.'],
    ['Premium support (yearly)', 'SUP-P', 480000, 'Named contact, four-hour response.'],
    ['Extra storage, 1 TB (yearly)', 'STO-1T', 60000, ''],
  ]) {
    if (catalogue.some(p => p.name === name)) continue;
    console.log(`product: ${name}`);
    const added = await amara.post('/business/crm/products', { name, code, unitPriceCents, description });
    if (added) catalogue = list(added);
  }
  const product = code => catalogue.find(p => p.code === code);
  const line = (code, quantity, discountBp = 0) => ({ productId: product(code)?.id ?? null, description: product(code)?.name ?? code, quantity, unitPriceCents: product(code)?.unitPriceCents ?? 0, discountBp });
  const deals = list(await amara.get('/business/crm/opportunities'));
  const deal = n => deals.find(o => o.name === n && ['prospecting', 'proposal', 'negotiation'].includes(o.stage));
  const terms = 'Prices exclude tax unless shown. Payment within 30 days of invoice.';
  const quote = async (dealName, content, accept) => {
    const o = deal(dealName);
    if (!o) return;
    if (list(await amara.get(`/business/crm/quotes?opportunityId=${o.id}`)).some(q => q.title === content.title)) return;
    console.log(`quote: ${content.title}`);
    const q = await amara.post(`/business/crm/opportunities/${o.id}/quotes`);
    if (!q) return;
    if (!(await amara.put(`/business/crm/quotes/${q.id}`, content))) { await amara.call('DELETE', `/business/crm/quotes/${q.id}`); return; }
    await amara.post(`/business/crm/quotes/${q.id}/send`);
    if (accept) await amara.post(`/business/crm/quotes/${q.id}/accept`, { markWon: false });
  };
  await quote('Northwind design partnership', { title: 'Design partnership, year one', validUntil: day(21), taxRateBp: 750, terms, notes: 'Includes the design partner discount.',
    lines: [line('SEAT-Y', 40, 1500), line('ONB', 1), line('SUP-P', 1, 2500)] }, false);
  await quote('Contoso annual plan', { title: 'Annual plan', validUntil: day(30), taxRateBp: 0, terms, lines: [line('SEAT-Y', 120, 1000), line('STO-1T', 2)] }, true);
}
const already = await amara.get(`/business/crm/customers/${customer('Northwind Traders')}/contacts`);
if (list(already).length > 0) { console.log('Already seeded (Northwind Traders has contacts). Nothing to do.'); process.exit(0); }

const projects = {};
for (const p of list(await amara.get('/work/projects?archived=false'))) projects[p.key] = p.id;

// ---- portfolio ------------------------------------------------------------------------------------
console.log('portfolio');
const pf = list(await amara.get('/work/portfolios')).find(p => p.name === '2027 company priorities');
if (pf) for (const k of ['LNCH', 'PLAT', 'HIRE']) if (projects[k]) await amara.post(`/work/portfolios/${pf.id}/projects`, { projectId: projects[k] });

// ---- customers: stages, contracts, contacts, history, follow-ups -------------------------------------
console.log('customers');
const opps = list(await amara.get('/business/crm/opportunities'));
const opp = n => opps.find(o => o.name === n)?.id;
for (const [n, stage] of [['Northwind design partnership', 'proposal'], ['Contoso annual plan', 'negotiation'], ['Fabrikam pilot', 'won']]) if (opp(n)) await amara.patch(`/business/crm/opportunities/${opp(n)}`, { status: stage });
for (const [c, n, amountCents, close, stage] of [['Northwind Traders', 'Northwind support add-on', 300000, -20, 'won'], ['Tailspin Toys', 'Tailspin holiday campaign', 250000, -10, 'lost'], ['Contoso Health', 'Contoso second region', 1800000, 90, null]]) {
  const made = byName(await amara.post('/business/crm/opportunities', { customerId: customer(c), name: n, amountCents, expectedClose: day(close) }), n);
  if (made && stage) await amara.patch(`/business/crm/opportunities/${made.id}`, { status: stage, reason: stage === 'lost' ? 'Chose a cheaper tool for the campaign' : null });
}
if (customer('Fabrikam Logistics')) await amara.post('/business/crm/contracts', { customerId: customer('Fabrikam Logistics'), title: 'Pilot agreement', valueCents: 900000, startsOn: day(-5), endsOn: day(85) });
if (customer('Northwind Traders')) await amara.post('/business/crm/contracts', { customerId: customer('Northwind Traders'), title: 'Support add-on', valueCents: 300000, startsOn: day(-20), endsOn: day(345) });

const contacts = {
  'Northwind Traders': [['Elena Ruiz', 'elena@northwind.example.com', '+44 20 7946 0101', 'Head of Operations', true], ['Marcus Bell', 'marcus@northwind.example.com', null, 'IT Manager', false]],
  'Contoso Health': [['Dr. Ifeoma Nwosu', 'ifeoma@contoso-health.example.com', '+234 1 555 0102', 'Chief Medical Officer', true], ['Paul Grant', 'paul@contoso-health.example.com', null, 'Procurement', false]],
  'Fabrikam Logistics': [['Hannah Lee', 'hannah@fabrikam.example.com', '+1 555 0103', 'VP Logistics', true]],
  'Tailspin Toys': [['Owen Price', 'owen@tailspin.example.com', null, 'Founder', true]],
};
const history = {
  'Northwind Traders': [['meeting', 'Design partner kick-off. They want shared inboxes first.', 0, 14], ['call', 'Elena asked for sandbox access before legal signs.', 0, 6], ['email', 'Sent the proposal and pricing sheet.', 0, 2]],
  'Contoso Health': [['call', 'Ifeoma wants data to stay in the EU region. Checking with Kofi.', 0, 9], ['note', 'Procurement needs a security questionnaire before the next step.', 1, 4]],
  'Fabrikam Logistics': [['meeting', 'Pilot signed. Five teams, ninety days.', 0, 5], ['email', 'Welcome pack and onboarding plan sent.', 0, 3]],
  'Tailspin Toys': [['call', 'Owen chose a cheaper tool for the holiday campaign. Revisit in spring.', 0, 10]],
};
for (const [c, rows] of Object.entries(contacts)) {
  const cid = customer(c);
  if (!cid) continue;
  let made = [];
  for (const [name, email, phone, jobTitle, main] of rows) made = list(await amara.post(`/business/crm/customers/${cid}/contacts`, { name, email, phone, jobTitle, main })) || made;
  for (const [kind, body, who, daysAgo] of history[c] ?? []) {
    const contact = made.find(x => x.name === rows[who]?.[0]);
    await amara.post(`/business/crm/customers/${cid}/history`, { kind, body, contactId: contact?.id ?? null, happenedAt: ago(daysAgo) });
  }
}
if (projects.CSX) {
  for (const [c, title, who, due] of [['Northwind Traders', 'Send Northwind the sandbox credentials', 'priya', 1], ['Contoso Health', 'Answer the Contoso security questionnaire', 'kofi', 5], ['Fabrikam Logistics', 'Fabrikam 30-day check-in', 'zainab', 25], ['Tailspin Toys', 'Call Tailspin about the spring plan', 'priya', 60]])
    if (customer(c)) await amara.post(`/business/crm/customers/${customer(c)}/follow-ups`, { projectId: projects.CSX, title, assigneeId: id(who), dueDate: day(due) });
}

// ---- assets and licences --------------------------------------------------------------------------
console.log('assets and licences');
const assets = list(await amara.get('/operations/assets'));
for (const [tag, who] of [['AST-001', 'kofi'], ['AST-002', 'tomas'], ['AST-010', 'priya']]) {
  const a = assets.find(x => x.tag === tag);
  if (a && !a.assignedTo) await amara.put(`/operations/assets/${a.id}`, { personId: id(who), status: 'in_use' });
}
const licences = list(await amara.get('/operations/licences'));
for (const [n, users] of [['Figma', ['tomas', 'priya']], ['GitHub Team', ['kofi', 'tomas']], ['Google Workspace', names]]) {
  const l = licences.find(x => x.name === n);
  if (l && l.seatsUsed === 0) for (const u of users) await amara.post(`/operations/licences/${l.id}/seats`, { personId: id(u) });
}

// ---- spending on the other cost centres -----------------------------------------------------------
console.log('purchasing');
const vendors = list(await amara.get('/business/vendors'));
const centres = list(await amara.get('/business/cost-centres'));
const vendor = n => vendors.find(v => v.name === n)?.id;
const centre = c => centres.find(x => x.code === c)?.id;
for (const [who, v, c, description, amountCents, approve] of [['priya', 'PrintWorks', 'MKT', 'Trade show stand graphics', 160000, true], ['zainab', 'DeskSpace Co', 'PPL', 'Two hot desks in London, three months', 90000, true], ['priya', 'PrintWorks', 'MKT', 'Customer case study booklets', 42000, null]]) {
  const o = await S[who].post('/business/orders', { vendorId: vendor(v), costCentreId: centre(c), description, amountCents });
  if (o?.id && approve !== null) await amara.post(`/business/orders/${o.id}/decision`, { approve, note: 'Approved.' });
}

// ---- estimates on open tasks ----------------------------------------------------------------------
console.log('estimates');
const minutes = [60, 120, 240, 480, 960];
for (const key of Object.keys(projects)) {
  const tasks = list(await amara.get(`/work/projects/${projects[key]}/tasks`));
  for (const t of tasks) if (!t.completedAt && !['completed', 'canceled'].includes(t.statusKind)) await amara.patch(`/work/tasks/${t.id}/schedule`, { estimateMinutes: minutes[(t.number ?? 0) % minutes.length] });
}

// ---- more meetings and decisions ------------------------------------------------------------------
console.log('meetings');
const occurrences = list(await amara.get(`/calendar/events?from=${day(-10)}T00:00:00Z&to=${day(12)}T00:00:00Z`));
const event = title => occurrences.find(e => e.title === title)?.eventId;
// Only an event's organiser can turn it into a meeting, so each one is set up as its organiser.
const meet = async (title, organiser, agenda, actions, decisions) => {
  const eventId = event(title);
  if (!eventId) return;
  const me = S[organiser];
  const found = await me.raw(`/api/v1/meetings/by-event/${eventId}`); // 404 until it is a meeting
  const m = found.status === 200 ? found.json : await me.post('/meetings', { eventId });
  if (!m?.id || m.agenda?.length) return;
  for (const [t, mins, who] of agenda) await me.post(`/meetings/${m.id}/agenda`, { title: t, minutes: mins, ownerId: id(who) });
  for (const [t, who, due] of actions) await me.post(`/meetings/${m.id}/actions`, { title: t, assigneeId: id(who), dueDate: day(due) });
  for (const [t, rationale, status] of decisions) await me.post('/meetings/decisions', { meetingId: m.id, title: t, rationale, status, decidedOn: day(-1) });
};
await meet('All-hands', 'amara', [['Hiring plan', 15, 'zainab'], ['Launch status', 15, 'priya'], ['Questions', 15, 'amara']], [['Post the hiring plan in #hiring', 'zainab', 2]], [['Hire two engineers before the launch', 'The platform team is the bottleneck for the launch.', 'decided']]);
await meet('Failover runbook walkthrough', 'kofi', [['Walk the runbook', 20, 'kofi'], ['Gaps and owners', 10, 'tomas']], [['Schedule a restore drill', 'kofi', 7]], [['Run a restore drill every quarter', 'The last drill found two gaps in the runbook.', 'proposed']]);
await meet('Design partner call: Northwind', 'amara', [['Their onboarding timeline', 15, 'priya'], ['Open questions', 20, 'tomas']], [['Send sandbox credentials to Northwind', 'priya', 1], ['Book follow-up call', 'tomas', 3]], [['Offer a sandbox before the contract closes', 'Lets them start while legal finishes.', 'decided']]);
await meet('Retro: Website refresh', 'amara', [['What went well', 15, 'tomas'], ['What did not', 15, 'priya'], ['Actions', 15, 'amara']], [['Write the redirect checklist for next time', 'kofi', 6]], [['Every launch gets a redirect checklist', 'Broken links cost us a week of support questions.', 'decided']]);

// ---- direct messages ------------------------------------------------------------------------------
console.log('direct messages');
const chatId = r => r?.id ?? r?.channel?.id;
const say = async (channel, lines) => { for (const [who, body] of lines) await S[who].post(`/chat/channels/${channel}/messages`, { body }); };
const dm1 = chatId(await amara.post('/chat/direct', { personId: id('kofi') }));
if (dm1) await say(dm1, [['amara', 'Have you got ten minutes before the all-hands?'], ['kofi', 'Yes, calling you now.'], ['amara', 'Thanks. Can you own the restore drill next week?'], ['kofi', 'On it. I will book the room.']]);
const dm2 = chatId(await S.priya.post('/chat/direct', { personId: id('tomas') }));
if (dm2) await say(dm2, [['priya', 'Can I get the launch banner in two sizes?'], ['tomas', 'Sure: 1200x630 and 1080x1080 by tomorrow.'], ['priya', 'Perfect, thank you!']]);
const group = chatId(await S.zainab.post('/chat/groups', { name: 'Launch support rota', memberIds: [id('zainab'), id('priya'), id('amara')] }));
if (group) await say(group, [['zainab', 'Draft rota is in the wiki. Please check your slots.'], ['priya', 'Swapped my Friday with Kofi, all good.'], ['amara', 'Looks great. Ship it.']]);

// ---- workflows ------------------------------------------------------------------------------------
console.log('workflows');
const existing = list(await amara.get('/automation/rules')).map(r => r.name);
const make = async (name, body) => { if (!existing.includes(name)) await amara.post('/automation/rules', { name, draft: false, ...body }); };
const step = (id2, type, config, extra = {}) => ({ id: id2, type, config, ...extra });
await make('Big expense approval', { trigger: 'request.created', graph: { start: 'c', steps: [
  step('c', 'condition', { label: 'IT request?', match: 'all', conditions: [{ field: 'category', op: 'eq', value: 'it' }] }, { yes: 'ap', no: 'w', x: 0, y: 0 }),
  step('ap', 'approval', { approverId: id('amara'), title: 'Approve {{title}}?' }, { next: 'n1', rejected: 'n2', x: -160, y: 150 }),
  step('n1', 'action', { type: 'notify', payloadField: 'requesterId', message: 'Approved: {{title}}' }, { x: -280, y: 300 }),
  step('n2', 'action', { type: 'notify', payloadField: 'requesterId', message: 'Not approved: {{title}}' }, { x: -40, y: 300 }),
  step('w', 'wait', { amount: 1, unit: 'days' }, { next: 'n3', x: 220, y: 150 }),
  step('n3', 'action', { type: 'notify', membershipId: id('kofi'), message: 'Check on {{title}}' }, { x: 220, y: 300 }),
] } });
await make('Urgent tasks need an owner', { trigger: 'task.created', graph: { start: 'c', steps: [
  step('c', 'condition', { label: 'Urgent?', match: 'all', conditions: [{ field: 'priority', op: 'eq', value: '4' }] }, { yes: 'n', x: 0, y: 0 }),
  step('n', 'action', { type: 'notify', membershipId: id('amara'), message: 'Urgent task: {{title}}', link: '/work/my-tasks' }, { x: 0, y: 150 }),
] } });
if (projects.CSX) await make('Friday customer check-in', { trigger: 'schedule', schedule: { frequency: 'weekly', weekday: 5, time: '15:00', timeZone: 'Africa/Lagos' }, graph: { start: 't', steps: [
  step('t', 'action', { type: 'create_task', projectId: projects.CSX, title: 'Weekly customer check-in notes', dueInDays: 3 }, { next: 'n', x: 0, y: 0 }),
  step('n', 'action', { type: 'notify', membershipId: id('priya'), message: 'Time for the weekly customer check-in.' }, { x: 0, y: 150 }),
] } });
// A request now starts the approval workflow, so there is something waiting for Amara.
const forms = list(await amara.get('/operations/forms'));
const it = forms.find(f => f.name === 'IT help');
if (it) await S.tomas.post(`/operations/forms/${it.id}/submit`, { data: { what: 'Second monitor for the design studio', urgency: 'Normal' } });

console.log('done.');
