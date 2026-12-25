// Fills Mail with conversations: one personal inbox (amara) and two shared ones (support, sales).
// Mail only arrives over IMAP, so this needs a throwaway GreenMail server on the compose network:
//   docker run -d --name eins-greenmail --network company-brain_default -p 127.0.0.1:3025:3025 \
//     -e GREENMAIL_OPTS="-Dgreenmail.setup.test.smtp -Dgreenmail.setup.test.imap -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.auth.disabled -Dgreenmail.users.login=email -Dgreenmail.users=amara:pw@eins.example.com,support:pw@eins.example.com,sales:pw@eins.example.com" \
//     greenmail/standalone:latest
//   node infra/tools/seed-mail.mjs --base http://eins-demo.localhost:3000 [--imap-host eins-greenmail]
// Run after seed-demo.mjs. Safe to run twice: it stops if support@eins.example.com is already connected.
// GreenMail keeps mail in memory: restarting it empties the inboxes on the next sync.
import http from 'node:http';
import net from 'node:net';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('base', 'http://demo.localhost:3000');
const imapHost = arg('imap-host', 'eins-greenmail');
const PASSWORD = 'demo password 2026';
const DOMAIN = 'eins.example.com';

class Session {
  jar = new Map();
  constructor(email) { this.email = email; }
  raw(path, method = 'GET', body) {
    const u = new URL(base);
    const headers = { Host: u.host, Cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (method !== 'GET') headers['X-XSRF-TOKEN'] = decodeURIComponent(this.jar.get('XSRF-TOKEN') ?? '');
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: u.port || 80, path, method, headers }, res => {
        for (const c of res.headers['set-cookie'] ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar.set(kv.slice(0, i), kv.slice(i + 1)); }
        const chunks = []; res.on('data', d => chunks.push(d));
        res.on('end', () => { const text = Buffer.concat(chunks).toString(); let json = null; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, json, text }); });
      });
      req.on('error', reject);
      if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });
  }
  async login() {
    await this.raw('/api/v1/auth/csrf');
    const r = await this.raw('/api/v1/auth/login', 'POST', { email: this.email, password: PASSWORD });
    if (r.status >= 400) throw new Error(`sign-in failed for ${this.email}: ${r.status}`);
    return this;
  }
  async call(method, path, body) {
    const r = await this.raw(`/api/v1${path}`, method, body);
    if (r.status >= 400) { process.exitCode = 1; console.warn(`  ! ${method} ${path} -> ${r.status} ${r.text.slice(0, 200)}`); return null; }
    return r.json;
  }
}

/** Delivers one raw message to one address. */
const smtp = (to, raw) => new Promise((resolve, reject) => {
  const steps = ['EHLO seed', 'MAIL FROM:<seed@example.com>', `RCPT TO:<${to}>`, 'DATA', raw.replace(/^\./gm, '..') + '\r\n.', 'QUIT'];
  const sock = net.connect(3025, '127.0.0.1');
  let buf = '';
  sock.setTimeout(10000, () => sock.destroy(new Error('SMTP timed out')));
  sock.on('error', reject);
  sock.on('close', () => (steps.length ? reject(new Error('SMTP closed early')) : resolve()));
  sock.on('data', d => {
    buf += d;
    const lines = buf.split('\r\n');
    if (!buf.endsWith('\r\n') || !/^\d{3} /.test(lines.at(-2))) return;
    buf = '';
    if (lines.at(-2)[0] > '3') return sock.destroy(new Error(`SMTP: ${lines.at(-2)}`));
    if (steps.length) sock.write(steps.shift() + '\r\n');
  });
});

const PEOPLE = {
  dana: ['Dana Reyes', 'dana@northwind.example.com'], omar: ['Omar Haddad', 'omar@contoso-health.example.com'],
  lena: ['Lena Fischer', 'lena@fabrikam.example.com'], sara: ['Sara Whitfield', 'sara@whitfield.example.com'],
  jonas: ['Jonas Berg', 'jonas@berg.example.com'], mina: ['Mina Park', 'mina@parkside.example.com'],
  chidi: ['Chidi Okeke', 'chidi@okeke.example.com'], billing: ['CloudHost Billing', 'billing@cloudhost.example.com'],
  desk: ['DeskSpace Accounts', 'accounts@deskspace.example.com'], recruit: ['Brightside Recruiting', 'hello@brightside.example.com'],
  news: ['SaaS Weekly', 'news@saasweekly.example.com'], tomas: ['Tomas Novak', 'tomas@demo.example.com'],
};
const run = Date.now();
let seq = 0;

/** Messages are [from, hours ago, text, options]; "us" is a reply from the mailbox itself. */
async function deliver(box, subject, messages) {
  const address = `${box}@${DOMAIN}`;
  const ids = [];
  const other = PEOPLE[messages.find(m => m[0] !== 'us')[0]];
  for (const [who, hoursAgo, text, opt = {}] of messages) {
    const mine = who === 'us';
    const from = mine ? [box === 'amara' ? 'Amara Okafor' : `eins ${box}`, address] : PEOPLE[who];
    const mid = `<seed-${run}-${++seq}@${from[1].split('@')[1]}>`;
    const head = [
      `From: ${from[0]} <${from[1]}>`, `To: ${mine ? `${other[0]} <${other[1]}>` : `<${address}>`}`,
      ...(opt.cc ? [`Cc: ${opt.cc}`] : []),
      `Subject: ${ids.length ? 'Re: ' : ''}${subject}`, `Date: ${new Date(run - hoursAgo * 3600e3).toUTCString().replace('GMT', '+0000')}`,
      `Message-ID: ${mid}`, ...(ids.length ? [`In-Reply-To: ${ids.at(-1)}`, `References: ${ids.join(' ')}`] : []), 'MIME-Version: 1.0',
    ];
    const part = (type, body) => [`Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', Buffer.from(body).toString('base64').replace(/.{76}/g, '$&\r\n')];
    const multi = (kind, parts) => [`Content-Type: multipart/${kind}; boundary="b${seq}"`, '', ...parts.flatMap(p => [`--b${seq}`, ...p]), `--b${seq}--`];
    let body = part('text/plain', text);
    if (opt.html) body = multi('alternative', [body, part('text/html', opt.html)]);
    if (opt.file) body = multi('mixed', [body, [`Content-Disposition: attachment; filename="${opt.file[0]}"`, ...part(opt.file[1], opt.file[2])]]);
    await smtp(address, [...head, ...body].join('\r\n'));
    ids.push(mid);
  }
}

const amara = await new Session('amara@demo.example.com').login();
const kofi = await new Session('kofi@demo.example.com').login();
const id = {};
for (const m of (await amara.call('GET', '/members')) ?? []) id[m.email.split('@')[0]] = m.membershipId;
const connected = (await amara.call('GET', '/mail/mailboxes')) ?? [];
if (connected.some(b => b.address === `support@${DOMAIN}`)) { console.log('Mail already seeded. Nothing to do.'); process.exit(0); }

console.log('delivering mail');
await deliver('support', 'Cannot export tasks to CSV', [
  ['dana', 52, 'Hi,\n\nWe need our task list in a spreadsheet for a board report. I cannot find an export button. Is there one?\n\nDana'],
  ['us', 49, 'Hi Dana,\n\nNot yet, but it is on our list. When is your board meeting? We can prepare the file for you in the meantime.\n\neins support'],
  ['dana', 26, 'It is next Tuesday. A file by Monday would be perfect, thank you.\n\nDana']]);
await deliver('support', 'Onboarding link says it has expired', [
  ['omar', 7, 'Hello,\n\nThree of my colleagues clicked their invitation within an hour and were told the link had expired. This is blocking our rollout today.\n\nOmar', { file: ['error-details.txt', 'text/plain', 'Invitation link expired\nCode: invitation_expired\nSeen by: 3 people\n'] }],
  ['omar', 2, 'Any news? We have a training session at 15:00.\n\nOmar']]);
await deliver('support', 'How do I change our workspace name?', [
  ['mina', 98, 'Hi! We rebranded. Where do I change the name of our workspace?\n\nMina'],
  ['us', 96, 'Hi Mina,\n\nAn owner can change it in Admin, under the workspace settings.\n\neins support'],
  ['mina', 95, 'Found it, thanks for the quick answer!']]);
await deliver('support', 'Two-factor codes not accepted', [['lena', 5, 'Since I changed phones my codes are refused. I still have my recovery codes. What should I do?\n\nLena']]);
await deliver('support', 'Feature request: dark mode for shared pages', [['chidi', 120, 'Our team works late. Dark mode on shared wiki pages would be very welcome.\n\nChidi']]);
await deliver('support', 'Invoice shows the wrong company address', [
  ['jonas', 30, 'Our invoice still shows the old address. Could you reissue it?\n\nJonas'],
  ['us', 28, 'Hi Jonas,\n\nOf course. Please send us the new address and we will reissue it.\n\neins support']]);

await deliver('sales', 'Pricing for 40 people', [
  ['sara', 74, 'Hello,\n\nWe are 40 people and comparing three tools. Could you send prices for an annual plan?\n\nSara Whitfield'],
  ['us', 71, 'Hi Sara,\n\nHappy to. Do you need single sign-on? That decides which plan fits best.\n\neins sales'],
  ['sara', 20, 'Yes, single sign-on is a must for us. A decision is due by the end of the month.\n\nSara']]);
await deliver('sales', 'Contract comments from our legal team', [['omar', 9, 'Hi,\n\nOur legal team has two comments, attached. Neither should be a blocker.\n\nOmar', { file: ['contract-comments.csv', 'text/csv', 'Clause,Comment\n4.2,Add 30 days notice\n9.1,Name the data region\n'] }]]);
await deliver('sales', 'Demo next week?', [['chidi', 3, 'Hi, I saw you at the conference. Could we get a 30 minute demo next week? Wednesday or Thursday suits us.\n\nChidi Okeke\nOkeke Retail']]);
await deliver('sales', 'Pilot results and next steps', [
  ['lena', 150, 'The pilot went well. 18 of 20 people used it every day.\n\nLena'],
  ['us', 147, 'That is great to hear, Lena. Shall we talk about rolling it out to the other teams?\n\neins sales']]);
await deliver('sales', 'Not moving forward this quarter', [['jonas', 200, 'Thanks for your time. Our budget is frozen until spring, so please check back then.\n\nJonas']]);

await deliver('amara', 'Northwind partnership: quick call?', [
  ['dana', 28, 'Hi Amara,\n\nWe would like to go from pilot to a full partnership. Do you have 20 minutes this week?\n\nDana'],
  ['us', 25, 'Hi Dana,\n\nWonderful news. Thursday at 14:00?\n\nAmara'],
  ['dana', 6, 'Thursday at 14:00 works. I will bring our operations lead.\n\nDana']]);
await deliver('amara', 'Your invoice CH-2027-0114', [['billing', 33, 'Your invoice CH-2027-0114 for 4,800.00 is ready.\n\nCloudHost Billing', { html: '<h2>Your invoice is ready</h2><p>Invoice <strong>CH-2027-0114</strong></p><table border="1" cellpadding="6"><tr><th>Item</th><th>Amount</th></tr><tr><td>Read replica and extra storage, 12 months</td><td>4,800.00</td></tr></table><p>Thank you,<br>CloudHost Billing</p>' }]]);
await deliver('amara', 'Shortlist for the senior engineer role', [['recruit', 12, 'Hello Amara,\n\nFour candidates are on the shortlist. Two can interview this week.\n\nBrightside Recruiting', { cc: 'Zainab Bello <zainab@demo.example.com>', file: ['shortlist.csv', 'text/csv', 'Candidate,Experience,Available\nCandidate A,9 years,This week\nCandidate B,7 years,This week\nCandidate C,11 years,Next week\nCandidate D,6 years,Next week\n'] }]]);
await deliver('amara', 'Homepage images for approval', [['tomas', 4, 'Three options are ready. I prefer the second one, but it needs a shorter headline.\n\nTomas']]);
await deliver('amara', 'Desk delivery is delayed', [['desk', 60, 'The delivery to your London office is now expected a week later than planned. We are sorry for the delay.\n\nDeskSpace']]);
await deliver('amara', 'This week: pricing pages that work', [['news', 45, 'Five pricing pages worth a look, and what they have in common.', { html: '<h1>Pricing pages that work</h1><p>Five pages worth a look, and what they have in common:</p><ul><li>One clear recommendation</li><li>Prices without a sales call</li><li>Short answers to common questions</li></ul>' }]]);

console.log('connecting mailboxes');
const boxes = {};
for (const [name, kind, displayName, members] of [['amara', 'personal', 'Amara Okafor'], ['support', 'shared', 'Support', ['amara', 'kofi', 'zainab']], ['sales', 'shared', 'Sales', ['amara', 'priya', 'tomas']]]) {
  const b = await amara.call('POST', '/mail/mailboxes', {
    address: `${name}@${DOMAIN}`, kind, displayName, username: `${name}@${DOMAIN}`, password: 'pw', sendVia: 'brain', backfillDays: 90, members: members?.map(n => id[n]),
    server: { imapHost, imapPort: 3143, imapTls: 'none', smtpHost: imapHost, smtpPort: 3025, smtpTls: 'none', source: 'manual' },
  });
  if (!b) continue;
  boxes[name] = b.id;
  const s = await amara.call('POST', `/mail/mailboxes/${b.id}/sync`);
  console.log(`  ${name}:`, JSON.stringify(s));
}

console.log('triage');
const threads = {};
for (const [name, box] of Object.entries(boxes)) for (const t of (await amara.call('GET', `/mail/mailboxes/${box}/threads`)) ?? []) threads[`${name}/${t.subject.replace(/^Re: /, '')}`] = t.id;
const on = (key, method, path, body, who = amara) => threads[key] ? who.call(method, `/mail/threads/${threads[key]}${path}`, body) : (process.exitCode = 1, console.warn(`  ! no conversation "${key}"`));
for (const [key, who, status] of [
  ['support/Cannot export tasks to CSV', 'kofi', 'open'], ['support/Onboarding link says it has expired', 'kofi', 'open'],
  ['support/How do I change our workspace name?', 'zainab', 'closed'], ['support/Invoice shows the wrong company address', 'zainab', 'waiting'],
  ['sales/Pricing for 40 people', 'priya', 'open'], ['sales/Contract comments from our legal team', 'amara', 'open'],
  ['sales/Pilot results and next steps', 'priya', 'waiting'], ['sales/Not moving forward this quarter', 'tomas', 'closed']]) {
  await on(key, 'PUT', '/assignee', { assigneeId: id[who] });
  await on(key, 'PUT', '/status', { status });
}
await on('support/Onboarding link says it has expired', 'POST', '/notes', { body: 'Same bug as the task in Customer success. Kofi, can you extend these three by hand before 15:00?', mentions: [id.kofi] });
await on('support/Onboarding link says it has expired', 'POST', '/notes', { body: 'On it. New links go out in ten minutes.', mentions: [] }, kofi);
await on('sales/Pricing for 40 people', 'POST', '/notes', { body: 'Good fit for the annual plan. Let us offer the launch discount.', mentions: [id.priya] });
const draft = async (key, subject, body, who = amara) => {
  const d = threads[key] && await who.call('GET', `/mail/threads/${threads[key]}`);
  const last = d?.messages?.filter(m => !m.fromAddr.endsWith(DOMAIN)).at(-1);
  if (last) await on(key, 'PUT', '/draft', { to: [last.fromAddr], subject: `Re: ${subject}`, body, replyToMessageId: last.id }, who);
};
await draft('support/Two-factor codes not accepted', 'Two-factor codes not accepted', 'Hi Lena,\n\nSign in with one of your recovery codes, then set up the new phone under your account settings.\n\n', kofi);
await draft('sales/Pricing for 40 people', 'Pricing for 40 people', 'Hi Sara,\n\nSingle sign-on is included in the annual plan. For 40 people that comes to ');
await draft('amara/Shortlist for the senior engineer role', 'Shortlist for the senior engineer role', 'Hello,\n\nThank you. Please book the two who are free this week with Zainab.\n\n');
const projects = (await amara.call('GET', '/work/projects')) ?? [];
const project = projects.find(p => p.key === 'CSX') ?? projects[0];
if (project) await on('support/Cannot export tasks to CSV', 'POST', '/task', { projectId: project.id, title: 'Prepare a CSV of tasks for Northwind' });
// the newer views (Starred, Archive, Junk, Drafts) and a signature, so nothing starts empty
const act = (action, ...keys) => {
  const ids = keys.map(k => threads[k]).filter(Boolean);
  return ids.length ? amara.call('POST', '/mail/threads/actions', { threadIds: ids, action }) : null;
};
await act('star', 'amara/Northwind partnership: quick call?', 'amara/Shortlist for the senior engineer role', 'sales/Pricing for 40 people');
await act('archive', 'amara/Desk delivery is delayed', 'support/How do I change our workspace name?');
await act('junk', 'amara/This week: pricing pages that work');
if (boxes.amara) {
  await amara.call('PUT', `/mail/mailboxes/${boxes.amara}/signature`, { signature: 'Amara Okafor\nFounder, eins' });
  await amara.call('PUT', `/mail/drafts/${crypto.randomUUID()}`, {
    mailboxId: boxes.amara, to: ['dana@northwind.example.com'], cc: ['zainab@demo.example.com'], subject: 'Agenda for Thursday',
    body: 'Hi Dana,\n\nA short agenda for Thursday:\n\n- Where the pilot stands\n- What a partnership covers\n- Next steps',
    bodyHtml: '<p>Hi Dana,</p><p>A short agenda for Thursday:</p><ul><li><p>Where the pilot stands</p></li><li><p>What a partnership covers</p></li><li><p>Next steps</p></li></ul>',
  });
}
for (const [name, box] of Object.entries(boxes)) console.log(`  ${name}: ${((await amara.call('GET', `/mail/mailboxes/${box}/threads`)) ?? []).length} conversations`);
console.log(process.exitCode ? 'finished with warnings' : 'done');
