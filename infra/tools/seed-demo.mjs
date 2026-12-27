// Fills the "demo" workspace with believable content so the screens aren't empty.
// Uses the real API (signed in as the demo people), so search, audit and access rules all apply.
//   node infra/tools/seed-demo.mjs [--base http://demo.localhost:3000]
// Safe to run twice: it stops if the project key "LNCH" already exists.
import http from 'node:http';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://demo.localhost:3000');
const PASSWORD = 'demo password 2026';

class Session {
  jar = new Map();
  constructor(email) { this.email = email; }
  raw(path, { method = 'GET', body } = {}) {
    const u = new URL(base);
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const headers = { Host: u.host, Cookie: cookie };
    if (method !== 'GET') headers['X-XSRF-TOKEN'] = decodeURIComponent(this.jar.get('XSRF-TOKEN') ?? '');
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: u.port || 80, path, method, headers }, res => {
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
  async call(method, path, body) {
    const r = await this.raw(`/api/v1${path}`, { method, body });
    if (r.status >= 400) { console.warn(`  ! ${method} ${path} -> ${r.status} ${r.text.slice(0, 160)}`); return null; }
    return r.json;
  }
  get(p) { return this.call('GET', p); }
  post(p, b = {}) { return this.call('POST', p, b); }
  patch(p, b) { return this.call('PATCH', p, b); }
}

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

const amara = await new Session('amara@demo.example.com').login();
const people = {};
for (const m of (await amara.get('/members')) ?? []) people[m.email.split('@')[0]] = m;
const id = n => people[n]?.membershipId;
console.log('people:', Object.keys(people).join(', '));

const sessions_ = { amara };
/** A signed-in session for a demo person, made once. */
async function sessionOf(who) {
  if (!who || !people[who]) return null;
  sessions_[who] ??= await new Session(`${who}@demo.example.com`).login();
  return sessions_[who];
}

const existing = (await amara.get('/work/projects')) ?? [];
if (existing.some(p => p.key === 'LNCH')) { console.log('Demo content already seeded (project LNCH exists). Nothing to do.'); process.exit(0); }

// ---- projects, milestones, tasks ------------------------------------------------------------------
const projects = [
  {
    key: 'LNCH', name: 'Product launch 2027', description: 'Ship the v2 platform to customers, with marketing, docs and support ready on day one.',
    startDate: day(-30), targetDate: day(60), labels: ['launch'], status: 'active',
    milestones: [['Beta with design partners', day(-5)], ['Public launch', day(55)]],
    tasks: [
      ['Finalise pricing page copy', 'done', 2, 'priya', -10, 0],
      ['Record product walkthrough video', 'done', 1, 'tomas', -6, 0],
      ['Onboard first five design partners', 'in_progress', 3, 'amara', 4, 0],
      ['Fix sign-up email delivery on Outlook', 'in_progress', 4, 'kofi', 2, 0],
      ['Launch checklist review', 'in_review', 2, 'zainab', 6, 1],
      ['Write release notes', 'todo', 2, 'priya', 12, 1],
      ['Load-test the billing flow', 'todo', 3, 'kofi', 15, 1],
      ['Press kit and logos', 'todo', 1, 'tomas', 25, 1],
      ['Support macros for top 20 questions', 'backlog', 1, 'zainab', 35, 1],
      ['Plan launch-day war room rota', 'backlog', 2, 'amara', 45, 1],
    ],
  },
  {
    key: 'PLAT', name: 'Platform reliability', description: 'Make the API fast and boring: backups, alerts, and clear runbooks.',
    startDate: day(-60), targetDate: day(30), labels: ['engineering'], status: 'active',
    milestones: [['Backups verified weekly', day(-14)], ['On-call runbooks published', day(20)]],
    tasks: [
      ['Restore drill from last night\'s backup', 'done', 3, 'kofi', -12, 0],
      ['Alert on p95 latency above 500 ms', 'done', 3, 'kofi', -3, 0],
      ['Add read replica for reporting', 'in_progress', 3, 'kofi', 9, 1],
      ['Write the database failover runbook', 'in_review', 2, 'tomas', 5, 1],
      ['Rotate API signing keys', 'todo', 4, 'kofi', 1, 1],
      ['Tune connection pool sizes', 'todo', 2, 'tomas', 14, 1],
      ['Quarterly dependency upgrade', 'backlog', 1, 'kofi', 28, 1],
    ],
  },
  {
    key: 'HIRE', name: 'Q1 hiring plan', description: 'Open and fill four roles: two engineers, a designer and a customer success lead.',
    startDate: day(-14), targetDate: day(75), labels: ['people'], status: 'active',
    milestones: [['Job descriptions approved', day(7)], ['Offers out', day(60)]],
    tasks: [
      ['Draft job descriptions for four roles', 'in_progress', 3, 'zainab', 5, 0],
      ['Agree salary bands with finance', 'in_review', 3, 'amara', 3, 0],
      ['Set up interview scorecards', 'todo', 2, 'zainab', 10, 0],
      ['Post roles on job boards', 'todo', 2, 'priya', 14, 1],
      ['Book panel interviews', 'backlog', 1, 'zainab', 30, 1],
      ['Prepare onboarding plan for new starters', 'backlog', 1, 'priya', 50, 1],
    ],
  },
  {
    key: 'WEB', name: 'Website refresh', description: 'New homepage, customer stories and a faster blog.',
    startDate: day(-45), targetDate: day(-3), labels: ['marketing'], status: 'done',
    milestones: [['New homepage live', day(-10)]],
    tasks: [
      ['Homepage redesign', 'done', 3, 'tomas', -20, 0],
      ['Collect three customer stories', 'done', 2, 'priya', -15, 0],
      ['Migrate blog to the new template', 'done', 1, 'priya', -8, 0],
      ['Redirect old URLs', 'done', 2, 'kofi', -6, 0],
    ],
  },
];

const created = {};
for (const p of projects) {
  console.log(`project ${p.key}`);
  const proj = await amara.post('/work/projects', { key: p.key, name: p.name, description: p.description, startDate: p.startDate, targetDate: p.targetDate, labels: p.labels, workspaceAccess: 'editor' });
  if (!proj) continue;
  const pid = proj.id ?? proj.project?.id;
  created[p.key] = pid;
  if (p.status !== 'active') await amara.patch(`/work/projects/${pid}`, { status: p.status });
  const ms = [];
  for (const [name, due] of p.milestones) { const m = await amara.post(`/work/projects/${pid}/milestones`, { name, dueDate: due }); ms.push(m?.id); }
  const taskIds = [];
  for (const [title, status, priority, who, due, mi] of p.tasks) {
    const t = await amara.post(`/work/projects/${pid}/tasks`, { title, status, priority, assigneeId: id(who), dueDate: day(due), description: `${title}.\n\nPart of **${p.name}**.` });
    if (t?.id) {
      taskIds.push(t.id);
      if (ms[mi]) await amara.patch(`/work/tasks/${t.id}`, { milestoneId: ms[mi] });
      // Estimates on most tasks, so Workload has something to weigh (every fourth stays unestimated, as in real life).
      if (taskIds.length % 4 !== 0) await amara.patch(`/work/tasks/${t.id}/schedule`, { estimateMinutes: [120, 240, 360, 480, 720, 960][taskIds.length % 6] });
      if (status === 'in_progress' || status === 'in_review') {
        const s = await sessionOf(who);
        await s?.post(`/work/tasks/${t.id}/time`, { minutes: 90 + (taskIds.length % 4) * 45, workedOn: day(-1), note: 'Worked on it' });
      }
    }
  }
  // a few comments from different people on the first active-looking tasks
  const talk = [['priya', 'Copy is approved on my side, over to you.'], ['kofi', 'Blocked on a config change, should be unblocked by tomorrow.'], ['tomas', 'Looks good. Added a screenshot to the shared drive.']];
  for (const [i, [who, body]] of talk.entries()) {
    if (!taskIds[i + 2]) continue;
    const s = await new Session(`${who}@demo.example.com`).login();
    await s.post(`/work/tasks/${taskIds[i + 2]}/comments`, { body });
  }
}

// ---- risks and status reports ---------------------------------------------------------------------
if (created.LNCH) {
  await amara.post(`/work/projects/${created.LNCH}/risks`, { title: 'Design partners slip their start dates', description: 'Two of five partners are still waiting on legal sign-off.', likelihood: 2, impact: 3, mitigation: 'Offer a sandbox so they can start before contracts close.', ownerId: id('amara') });
  await amara.post(`/work/projects/${created.LNCH}/risks`, { title: 'Billing flow untested at launch volume', likelihood: 2, impact: 3, mitigation: 'Load test two weeks before launch.', ownerId: id('kofi') });
  await amara.post(`/work/projects/${created.LNCH}/status-reports`, { health: 'at_risk', summary: 'Beta is running, but partner onboarding is behind by about a week. Billing load test is the next big item.' });
}
if (created.PLAT) {
  await amara.post(`/work/projects/${created.PLAT}/risks`, { title: 'Single database node', description: 'No standby yet. A node failure means hours of downtime.', likelihood: 2, impact: 3, mitigation: 'Read replica now, automated failover next.', ownerId: id('kofi') });
  await amara.post(`/work/projects/${created.PLAT}/status-reports`, { health: 'on_track', summary: 'Backups verified, latency alert live. Replica work is on schedule.' });
}
if (created.HIRE) await amara.post(`/work/projects/${created.HIRE}/status-reports`, { health: 'on_track', summary: 'Salary bands almost agreed; job descriptions in draft.' });

// ---- portfolio ------------------------------------------------------------------------------------
const pf = await amara.post('/work/portfolios', { name: '2027 company priorities', description: 'Everything that moves the company this year.' });
const pfId = pf?.portfolio?.id ?? pf?.id; // the API answers with the portfolio and its projects
if (pfId) for (const k of ['LNCH', 'PLAT', 'HIRE']) if (created[k]) await amara.post(`/work/portfolios/${pfId}/projects`, { projectId: created[k] });

// ---- goals and key results ------------------------------------------------------------------------
const goal = await amara.post('/work/goals', { level: 'company', title: 'Launch v2 and reach 50 paying customers', description: 'The one number we are all working towards this year.', periodStart: day(-30), periodEnd: day(150) });
if (goal) {
  const gid = goal.goal.id;
  const krs = ['Ship v2 to all customers', 'Sign 10 design partners', 'Keep p95 API latency under 500 ms', 'Hire four people by end of Q1'];
  const links = [created.LNCH, created.LNCH, created.PLAT, created.HIRE];
  for (const [i, title] of krs.entries()) {
    const g = await amara.post(`/work/goals/${gid}/key-results`, { title });
    const kr = g?.keyResults?.find(k => k.title === title);
    if (kr && links[i]) await amara.post(`/work/key-results/${kr.id}/links`, { type: 'project', id: links[i] });
  }
}

// ---- meetings, so Workload's "In meetings" and the calendar aren't empty ---------------------------------
const at = (dayOffset, hour, minutes = 0) => { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(hour, minutes, 0, 0); return d.toISOString(); };
const meetings = [
  // [title, first day from today, hour, length in hours, people, how many weeks it repeats]
  ['Weekly team sync', 1, 10, 1, ['kofi', 'priya', 'tomas', 'zainab'], 4],
  ['Launch planning', 2, 14, 2, ['kofi', 'priya', 'tomas'], 3],
  ['Hiring panel', 3, 11, 3, ['zainab', 'tomas'], 2],
  ['Design partner calls', 4, 9, 4, ['priya', 'kofi'], 3],
];
for (const [title, first, hour, hours, who, weeks] of meetings) {
  for (let w = 0; w < weeks; w++) {
    await amara.post('/calendar/events', { title, startsAt: at(first + w * 7, hour), endsAt: at(first + w * 7, hour + hours), attendeeIds: who.map(id).filter(Boolean) });
  }
}

// ---- chat -----------------------------------------------------------------------------------------
const convo = [
  ['general', 'Everyone in the company, for anything that does not fit elsewhere.', [
    ['amara', 'Welcome to the new workspace. Projects, wiki and chat are all here now, so please move your trackers across this week.'],
    ['priya', 'Done with mine. The launch checklist is under Product launch 2027.'],
    ['tomas', 'Nice. The new homepage is live, by the way. Thanks everyone for the quick reviews.'],
    ['zainab', 'Reminder: all-hands on Thursday at 10:00. We will walk through the hiring plan.'],
  ]],
  ['launch-room', 'Day-to-day for the 2027 launch.', [
    ['amara', 'Five design partners onboarded by Friday is the target. Who needs help?'],
    ['kofi', 'Outlook is bouncing our sign-up emails. I have a fix in review, will deploy this afternoon.'],
    ['priya', 'I will update the release notes as soon as that ships.'],
    ['amara', 'Great. Flagging it as at risk in the weekly report until partners are in.'],
  ]],
  ['engineering', 'Build, deploy, break, fix.', [
    ['kofi', 'Restore drill passed. Backup from 02:00 restored in 11 minutes.'],
    ['tomas', 'I started the failover runbook. Can someone review the diagram?'],
    ['kofi', 'On it after lunch.'],
  ]],
];
for (const [name, topic, msgs] of convo) {
  const ch = await amara.post('/chat/channels', { name, topic });
  if (!ch?.id) continue;
  const sessions = {};
  for (const [who, body] of msgs) {
    sessions[who] ??= await new Session(`${who}@demo.example.com`).login();
    if (who !== 'amara') await sessions[who].post(`/chat/channels/${ch.id}/join`);
    await sessions[who].post(`/chat/channels/${ch.id}/messages`, { body });
  }
}

console.log('done. Sign in at', base, 'as amara@demo.example.com /', PASSWORD);
