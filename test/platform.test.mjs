import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { clock, ignoreReason, openSlots, understand } from '../docs/platform/agent.mjs';
import { DOCUMENTS, makeDocument } from '../docs/platform/documents.mjs';
import { address, buildMail, parseMail } from '../platform/src/mail.mjs';
import worker, { checkMail, tick } from '../platform/src/worker.mjs';

const SITE = 'https://chedevs1111.github.io', HOME = 'https://platform.test', PASSWORD = 'a long test password';

/** A pretend mail server: hands out `inbox` over IMAP and collects what is sent over SMTP. */
function mailServer(inbox = []) {
  const sent = [], commands = [];
  const connect = ({ port }) => {
    const enc = new TextEncoder();
    let out, data = null;
    const say = (s) => out.enqueue(enc.encode(s));
    const readable = new ReadableStream({ start(c) { out = c; say(port === 993 ? '* OK ready\r\n' : '220 ready\r\n'); } });
    const imap = (line) => {
      const [tag, ...rest] = line.split(' '), cmd = rest.join(' ');
      commands.push(cmd);
      if (/^LOGIN/.test(cmd) && !cmd.includes('"mail pass"')) return say(`${tag} NO wrong password\r\n`);
      if (/^SELECT/.test(cmd)) say(`* OK [UIDVALIDITY 7] ok\r\n* OK [UIDNEXT ${inbox.length + 1}] ok\r\n`);
      if (/^UID SEARCH/.test(cmd)) say(`* SEARCH ${inbox.map((_, i) => i + 1).join(' ')}\r\n`);
      const uid = cmd.match(/^UID FETCH (\d+)/)?.[1];
      if (uid) { const raw = enc.encode(inbox[uid - 1]); say(`* 1 FETCH (UID ${uid} BODY[]<0> {${raw.length}}\r\n`); out.enqueue(raw); say(')\r\n'); }
      say(`${tag} OK done\r\n`);
    };
    const smtp = (line) => {
      if (data) { if (line === '.') { sent.push({ to: data.to, raw: data.lines.join('\r\n'), ...parseMail(data.lines.join('\r\n')) }); data = null; say('250 ok\r\n'); } else data.lines.push(line); return; }
      if (/^EHLO/.test(line)) return say('250-hello\r\n250 AUTH PLAIN\r\n');
      if (/^AUTH/.test(line)) return say('235 ok\r\n');
      if (/^RCPT/.test(line)) { connect.to = line.match(/<(.+)>/)[1]; return say('250 ok\r\n'); }
      if (line === 'DATA') { data = { to: connect.to, lines: [] }; return say('354 go\r\n'); }
      say(line === 'QUIT' ? '221 bye\r\n' : '250 ok\r\n');
    };
    let held = '';
    const writable = new WritableStream({ write(chunk) { held += new TextDecoder().decode(chunk); let i; while ((i = held.indexOf('\r\n')) >= 0) { const l = held.slice(0, i); held = held.slice(i + 2); (port === 993 ? imap : smtp)(l); } } });
    return { readable, writable, close: async () => {} };
  };
  return { connect, sent, inbox, commands };
}

function platform(mail = mailServer()) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../platform/migrations/0001_start.sql', import.meta.url), 'utf8'));
  const prepare = (sql) => { let v = []; const q = () => db.prepare(sql); return { bind(...x) { v = x; return this; }, all: async () => ({ results: q().all(...v) }), first: async () => q().get(...v) ?? null, run: async () => ({ meta: { changes: Number(q().run(...v).changes) } }) }; };
  const env = { DB: { prepare }, CONNECT: mail.connect, ASSETS: { fetch: async (r) => new Response(new URL(r.url).pathname) }, AI: { run: async () => ({ response: 'Thank you. An attorney will answer this in a consultation.\n\nBBM Legal' }) },
    PLATFORM_PASSWORD: PASSWORD, MAIL_PASSWORD: 'mail pass', MAIL_HOST: 'mail.test', MAIL_USER: 'info@firm.test', WEBSITES: SITE, PLATFORM_URL: HOME };
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request(HOME + path, { method, headers: { origin: HOME, cookie, ...headers }, body: body ? JSON.stringify(body) : undefined }), env);
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return res;
  };
  const site = (body, headers) => call('POST', '/api/public/requests', body, { origin: SITE, cookie: '', ...headers });
  return { env, db, mail, call, site, signIn: () => call('POST', '/api/login', { password: PASSWORD }), rows: (sql) => db.prepare(sql).all() };
}

const slots = () => openSlots({ times: '09:00, 11:00, 14:00', closed: '2026-12-21, 2026-12-22, 2026-12-23, 2026-12-24, 2026-12-28, 2026-12-29, 2026-12-30, 2026-12-31' }, [], clock().day);
let n = 0;
const request = (more = {}) => { n += 1; return { ref: `BBM-261219-T${String(n).padStart(3, '0')}`, name: `Client ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[n % 26]}`, phone: `082000${String(1000 + n)}`, topic: 'Divorce', safe: 'WhatsApp or phone', slot: slots()[0], how: 'Phone call', ...more }; };
const letter = (from, subject, text, extra = '') => `From: ${from}\r\nTo: info@firm.test\r\nSubject: ${subject}\r\nMessage-ID: <m${++n}@x.test>\r\n${extra}Content-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`;
async function emailed(...letters) { const p = platform(); await checkMail(p.env); for (const l of letters) { p.mail.inbox.push(l); await checkMail(p.env); } return p; }

test('nothing opens without the password, and it is never sent to the browser', async () => {
  const p = platform();
  for (const path of ['/', '/app.js', '/index.html']) assert.equal((await p.call('GET', path)).headers.get('location'), '/login.html', path);
  for (const [m, path] of [['GET', '/api/state'], ['POST', '/api/documents'], ['POST', '/api/mail'], ['DELETE', '/api/enquiries/x']]) assert.equal((await p.call(m, path, m === 'GET' ? undefined : {})).status, 401, path);
  assert.equal((await p.call('POST', '/api/login', { password: 'wrong' })).status, 401);
  const ok = await p.signIn();
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  assert.equal(await (await p.call('GET', '/')).text(), '/index.html');
  const state = await (await p.call('GET', '/api/state')).text();
  assert.ok(!state.includes(PASSWORD) && !state.includes('mail pass'));
  p.env.PLATFORM_PASSWORD = 'a different password';
  assert.equal((await p.call('GET', '/api/state')).status, 401, 'changing the password signs everyone out');
});

test('a missing or short password keeps the platform shut', async () => {
  const p = platform();
  for (const pw of [undefined, '', 'short']) { p.env.PLATFORM_PASSWORD = pw; assert.equal((await p.call('POST', '/api/login', { password: pw ?? '' })).status, 503); }
});

test('password guessing is stopped after 8 tries, and other sites cannot send commands', async () => {
  const p = platform();
  for (let i = 0; i < 8; i++) await p.call('POST', '/api/login', { password: 'no' });
  assert.equal((await p.signIn()).status, 429);
  const q = platform(); await q.signIn();
  assert.equal((await q.call('POST', '/api/tasks', { title: 'x' }, { origin: 'https://evil.test' })).status, 403);
});

test('a website booking is confirmed at once, blocks that time and emails the client', async () => {
  const p = platform(), r = request({ email: 'thandi@example.com' });
  assert.deepEqual(await (await p.site(r)).json(), { confirmed: true, emailed: true });
  const times = await (await p.call('GET', '/api/public/times')).json();
  assert.deepEqual(times.taken, [r.slot]);
  assert.ok(!JSON.stringify(times).includes('Client'), 'the public list holds no names');
  const toClient = p.mail.sent.find((m) => m.to === 'thandi@example.com');
  assert.match(toClient.text, /confirmed for/);
  assert.match(toClient.raw, /Auto-Submitted: auto-replied/);
  assert.ok(p.mail.sent.some((m) => m.to === 'enquiries@bbm.africa' && /New booking/.test(m.subject)));
  assert.deepEqual(await (await p.site(r)).json(), { confirmed: true, emailed: false }, 'sending twice changes nothing');
  assert.equal(p.rows('SELECT * FROM enquiries').length, 1);
});

test('two people asking for one time: only the first is booked', async () => {
  const p = platform();
  const both = await Promise.all([p.site(request()), p.site(request())].map(async (r) => (await (await r).json()).confirmed));
  assert.deepEqual(both.sort(), [false, true]);
});

test('closed days, weekends, odd hours, past days and possible conflicts are never booked automatically', async () => {
  const p = platform();
  for (const slot of ['2026-12-25 09:00', '2020-01-06 09:00', slots()[0].replace(/..:..$/, '03:00')]) assert.equal((await (await p.site(request({ slot }))).json()).confirmed, false, slot);
  p.env.DB.prepare("INSERT INTO enquiries (id, source, received, name, other) VALUES ('1', 'desk', '2026-01-01', 'Jane Other', 'Sipho Example')").run();
  const q = await (await p.site(request({ name: 'Sipho Example' }))).json();
  assert.equal(q.confirmed, false);
  assert.ok(!JSON.stringify(q).includes('conflict'), 'the person is not told why');
  assert.ok(p.rows('SELECT title FROM tasks').some((t) => /conflict/.test(t.title)));
});

test('someone who asked not to be contacted is never emailed', async () => {
  const p = platform();
  await p.site(request({ email: 'quiet@example.com', safe: 'I will contact you' }));
  assert.ok(!p.mail.sent.some((m) => m.to === 'quiet@example.com'));
});

test('the website route refuses other sites, bad input and floods', async () => {
  const p = platform();
  assert.equal((await p.site(request(), { origin: 'https://evil.test' })).status, 403);
  for (const bad of [{ ref: 'x' }, { name: '' }, { phone: '12' }, { email: 'a@b.com>\r\nRCPT TO:<c@d.com' }, { slot: 'soon' }]) assert.equal((await p.site(request(bad))).status, 400, JSON.stringify(bad));
  let last; for (let i = 0; i < 7; i++) last = await p.site(request({ slot: '' }));
  assert.equal(last.status, 429);
});

test('the first mailbox check answers nothing old, and messages stay unread', async () => {
  const p = platform(mailServer([letter('Old <old@example.com>', 'Book a consultation', 'Please')]));
  await checkMail(p.env);
  assert.equal(p.mail.sent.length, 0);
  p.mail.inbox.push(letter('Neo <neo@example.com>', 'Hello', 'I want to book an appointment'));
  await checkMail(p.env); await checkMail(p.env);
  assert.equal(p.mail.sent.length, 1, 'answered once only');
  assert.ok(p.mail.commands.every((c) => !/STORE|DELETE|EXPUNGE/.test(c)) && p.mail.commands.some((c) => /BODY\.PEEK/.test(c)));
});

test('email booking: three open times are offered, and replying with a number books it', async () => {
  const p = await emailed(letter('Neo Example <neo@example.com>', 'Appointment', 'Can I book a consultation?'), letter('Neo Example <neo@example.com>', 'Re: Appointment', '2\r\n\r\nOn Mon, BBM Legal wrote:\r\n> 1. Monday'));
  assert.match(p.mail.sent[0].text, /Reply with 1, 2 or 3/);
  const [row] = p.rows('SELECT name, slot, status FROM enquiries');
  assert.deepEqual([row.name, row.slot, row.status], ['Neo Example', slots()[1], 'Consultation booked']);
  assert.match(p.mail.sent.find((m) => /confirmed for/.test(m.text)).to, /neo@/);
});

test('a website booking sent by email as well is one booking, confirmed to the sender', async () => {
  const p = platform(); await checkMail(p.env);
  const r = request(); await p.site(r);
  p.mail.inbox.push(letter('T <t@example.com>', 'Website booking', `Website booking ${r.ref}\r\nName: ${r.name}\r\nPhone: ${r.phone}\r\nConsultation: ${r.slot}\r\nMeet by: Phone call`));
  await checkMail(p.env);
  assert.equal(p.rows('SELECT * FROM enquiries').length, 1);
  assert.ok(p.mail.sent.some((m) => m.to === 't@example.com' && /confirmed for/.test(m.text)));
});

test('knowing a reference is not enough to learn about someone else\'s booking', async () => {
  const p = platform(); await checkMail(p.env);
  const r = request(); await p.site(r);
  p.mail.inbox.push(letter('X <x@example.com>', 'Website booking', `Website booking ${r.ref}\r\nName: ${r.name}\r\nPhone: 0829999999\r\nConsultation: ${r.slot}`));
  await checkMail(p.env);
  assert.ok(!p.mail.sent.some((m) => m.to === 'x@example.com'));
  assert.equal(p.rows('SELECT email FROM enquiries')[0].email, '');
});

test('anyone can email for a form and gets a Word file; legal drafts never go out by themselves', async () => {
  const p = await emailed(letter('A <a@example.com>', 'Document checklist', 'Please send it'));
  assert.match(p.mail.sent[0].raw, /filename="BBM-checklist-[\d-]+\.docx"/);
  for (const title of ['Please send an engagement letter', 'Send me an authority to act', 'Write a letter for me']) assert.ok(!understand({ headers: {}, subject: title, text: '' }).docs, title);
  assert.deepEqual(DOCUMENTS.filter((d) => d.auto).map((d) => d.id), ['checklist', 'client-form', 'budget', 'guide']);
});

test('legal questions get a receipt only; the AI draft waits for a person', async () => {
  const p = await emailed(letter('B <b@example.com>', 'My house', 'Will I lose my house?'));
  assert.equal(p.mail.sent.length, 1);
  assert.match(p.mail.sent[0].text, /a person will reply/);
  assert.ok(!p.mail.sent[0].text.includes('An attorney will answer this'));
  const [m] = p.rows("SELECT id, status, draft FROM messages WHERE direction = 'in'");
  assert.equal(m.status, 'waiting'); assert.match(m.draft, /attorney will answer/);
  await p.signIn();
  assert.equal((await p.call('POST', `/api/messages/${m.id}/send`, { text: 'Checked reply' })).status, 200);
  assert.equal((await p.call('POST', `/api/messages/${m.id}/send`, { text: 'Checked reply' })).status, 409, 'never sent twice');
  assert.equal(p.mail.sent.filter((s) => s.text === 'Checked reply').length, 1);
});

test('danger is flagged as urgent and stays with a person', async () => {
  const p = await emailed(letter('C <c@example.com>', 'Book', 'I need to book, he threatened me and I am scared'));
  const [m] = p.rows("SELECT urgent, status FROM messages WHERE direction = 'in'");
  assert.deepEqual([m.urgent, m.status], [1, 'waiting']);
  assert.match(p.mail.sent[0].text, /10111/);
});

test('robots, newsletters, bounces, forged senders and the firm itself get no reply', async () => {
  const p = await emailed(letter('x <mailer-daemon@example.com>', 'Book', 'book'), letter('n <news@example.com>', 'Book', 'book', 'List-Unsubscribe: <x>\r\n'), letter('o <o@example.com>', 'Book', 'book', 'Auto-Submitted: auto-replied\r\n'),
    letter('me <info@firm.test>', 'Book', 'book'), letter('f <f@example.com>', 'Book', 'book', 'Authentication-Results: mx; spf=fail\r\n'));
  assert.equal(p.mail.sent.length, 0);
  assert.equal(ignoreReason({ headers: {}, email: 'real@example.com' }, 'info@firm.test'), '');
});

test('one person gets at most five automatic replies a day', async () => {
  const p = await emailed(...Array.from({ length: 8 }, () => letter('D <d@example.com>', 'checklist', 'checklist')));
  assert.equal(p.mail.sent.length, 5);
});

test('a wrong mailbox password is reported, not hidden', async () => {
  const p = platform(); p.env.MAIL_PASSWORD = 'wrong';
  assert.match(await checkMail(p.env), /Sign-in refused/);
  assert.ok(!JSON.stringify(p.rows('SELECT * FROM log')).includes('"wrong"'));
});

const at = (iso) => Date.parse(`${iso}:00+02:00`);
test('the report goes out once from 17:00, Monday to Friday only', async () => {
  const p = platform(); await p.site(request({ name: 'Report Person' })); p.mail.sent.length = 0;
  const reports = () => p.mail.sent.filter((m) => /daily report/.test(m.subject)).length;
  for (const [when, total] of [['2026-12-19T18:00', 0], ['2026-12-20T18:00', 0], ['2026-12-21T16:55', 0], ['2026-12-21T17:00', 1], ['2026-12-21T17:05', 1], ['2026-12-22T17:00', 2], ['2026-12-25T17:00', 3]]) { await tick(p.env, at(when)); assert.equal(reports(), total, when); }
  assert.match(p.mail.sent.at(-1).text, /Needs a person now[\s\S]*Next consultations[\s\S]*Report Person/);
});

test('a report that could not be emailed is tried again', async () => {
  const p = platform(); const good = p.env.CONNECT;
  p.env.CONNECT = () => { throw new Error('down'); };
  await tick(p.env, at('2026-12-21T17:00')); assert.equal(p.rows('SELECT emailed FROM reports')[0].emailed, 0);
  p.env.CONNECT = good; await tick(p.env, at('2026-12-21T17:05'));
  assert.equal(p.rows('SELECT emailed FROM reports')[0].emailed, 1);
});

test('clients are reminded once, the day before', async () => {
  const p = platform(), r = request({ email: 'r@example.com' }); await p.site(r); p.mail.sent.length = 0;
  const eve = at(`${new Date(Date.parse(r.slot.slice(0, 10)) - 864e5).toISOString().slice(0, 10)}T09:00`);
  await tick(p.env, eve); await tick(p.env, eve + 3e5);
  assert.equal(p.mail.sent.filter((m) => /A reminder/.test(m.text)).length, 1);
});

test('the desk cannot double book, and deleting a person removes their emails and tasks', async () => {
  const p = platform(); await p.signIn(); const r = request({ email: 'z@example.com' }); await p.site(r);
  const add = await p.call('POST', '/api/enquiries', { name: 'Second', slot: r.slot, status: 'Consultation booked' });
  assert.equal(add.status, 409); assert.equal(p.rows('SELECT * FROM enquiries').length, 1);
  const { id } = p.rows('SELECT id FROM enquiries')[0];
  await p.call('DELETE', `/api/enquiries/${id}`, {});
  assert.equal(p.rows("SELECT * FROM messages WHERE address = 'z@example.com'").length + p.rows('SELECT * FROM tasks').length + p.rows('SELECT * FROM enquiries').length, 0);
});

test('documents: fields are required, text is made safe, and drafts say so', () => {
  assert.throws(() => makeDocument('letter', { To: 'x' }), /Please fill in: Subject/);
  const text = (b) => new TextDecoder().decode(b);
  assert.ok(text(makeDocument('letter', { To: '<w:evil/>', Subject: 'A & B', Message: 'one\ntwo', 'Signed by': 'Me' }).bytes).includes('&lt;w:evil/&gt;'));
  for (const d of DOCUMENTS) { const doc = text(makeDocument(d.id, Object.fromEntries(d.fields.map((f) => [f, 'x']))).bytes); assert.equal(/DRAFT: an attorney must check/.test(doc), /draft/.test(d.title), d.id); }
});

test('email: addresses and subjects cannot smuggle commands; accents and html are read', () => {
  for (const bad of ['a@b', 'a b@c.com', 'a@b.com\r\nRCPT TO:<x@y.com>', '']) assert.throws(() => address(bad));
  const raw = buildMail('info@firm.test', { to: 'a@b.com', subject: 'Hi\r\nBcc: x@y.com', text: 'Môre' });
  assert.ok(!/^Bcc:/m.test(raw)); assert.equal(parseMail(raw).text, 'Môre');
  const m = parseMail('From: =?utf-8?Q?Andr=C3=A9?= <a@b.com>\r\nSubject: =?utf-8?B?SMOpbGxv?=\r\nContent-Type: multipart/alternative; boundary=x\r\n\r\n--x\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>Dankie, Ren=C3=A9</p>\r\n--x--');
  assert.deepEqual([m.name, m.subject, m.text], ['André', 'Héllo', 'Dankie, René']);
});

test('the platform uses the same desk logic and design as the public pages', () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  for (const f of ['app.js', 'app.css', 'whatsapp.mjs', 'mailboxes.mjs']) assert.equal(read(`../platform/public/${f}`), read(`../docs/platform/${f}`), f);
  assert.equal(read('../docs/platform/deadlines.mjs'), read('../src/deadlines.mjs'));
  for (const f of ['enquiries.mjs', 'glass.css', 'glass.js', 'logo.svg']) assert.equal(read(`../platform/public/${f}`), read(`../docs/${f}`), f);
});
