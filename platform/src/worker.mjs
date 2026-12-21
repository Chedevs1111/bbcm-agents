/**
 * BBM Agents platform. Everything except the sign-in page and the two website routes needs the password.
 * Secrets, set by the firm and never stored in this repository:
 *   PLATFORM_PASSWORD  opens the platform (12 characters or more)
 *   MAIL_PASSWORD      the password of the MAIL_USER mailbox; without it no email is read or sent
 */
import { waNumber, conflicts, slotText, STATUSES } from '../../docs/enquiries.mjs';
import { addDays, clock, DRAFT_PROMPT, fresh, ignoreReason, list, openSlots, REPLIES, report, understand } from '../../docs/platform/agent.mjs';
import { DOCUMENTS, makeDocument } from '../../docs/platform/documents.mjs';
import { address, readInbox, sendMail } from './mail.mjs';

const BOOKED = 'Consultation booked';
const MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
const SWITCHES = ['auto_confirm', 'auto_reply', 'auto_documents', 'auto_reminders'];

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
const all = async (env, sql, ...v) => (await env.DB.prepare(sql).bind(...v).all()).results;
const one = (env, sql, ...v) => env.DB.prepare(sql).bind(...v).first();
const run = async (env, sql, ...v) => (await env.DB.prepare(sql).bind(...v).run()).meta.changes;
const log = (env, who, what) => run(env, 'INSERT INTO log (at, who, what) VALUES (?, ?, ?)', clock().at, who, String(what).slice(0, 300));
const settings = async (env) => Object.fromEntries((await all(env, 'SELECT key, value FROM settings')).map((s) => [s.key, s.value]));
const save = (env, key, value) => run(env, 'INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2', key, value);
const sha = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const trim = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);

/** Counts tries under one key; false once there have been `limit` in the last `minutes`. */
async function allow(env, key, limit, minutes) {
  const since = Date.now() - minutes * 6e4;
  const { n } = await one(env, 'SELECT COUNT(*) AS n FROM hits WHERE key = ? AND at > ?', key, since);
  if (n >= limit) return false;
  await run(env, 'INSERT INTO hits (key, at) VALUES (?, ?)', key, Date.now());
  return true;
}

// ---- Email ----

async function email(env, mail, { intent = '', auto = false, offer = '' } = {}) {
  if (!env.MAIL_PASSWORD) throw new Refused(409, 'Email is not connected yet');
  const to = address(mail.to);
  const connect = env.CONNECT ?? (await import('cloudflare:sockets')).connect;
  await sendMail(connect({ hostname: env.MAIL_HOST, port: 465 }, { secureTransport: 'on' }), env.MAIL_USER, env.MAIL_PASSWORD, { ...mail, auto });
  await run(env, "INSERT INTO messages (id, at, direction, address, subject, body, intent, status, offer) VALUES (?, ?, 'out', ?, ?, ?, ?, ?, ?)",
    crypto.randomUUID(), clock().at, to, trim(mail.subject, 200), mail.text.slice(0, 6000), intent, auto ? 'automatic' : 'sent', offer);
}

/** An automatic email that must not stop the work around it. Says whether it went out. */
async function tryEmail(env, mail, options) {
  if (!env.MAIL_PASSWORD) return false;
  try { await email(env, mail, options); return true; } catch (e) { await log(env, 'Problem', `Email to ${mail.to} was not sent: ${e.message}`); return false; }
}

const task = (env, title, due, enquiry = '') => run(env, 'INSERT INTO tasks (id, created, title, due, enquiry) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), clock().day, trim(title, 200), due, enquiry);

// ---- Bookings ----

const taken = async (env) => (await all(env, 'SELECT slot FROM enquiries WHERE status = ? AND slot > ?', BOOKED, clock().day)).map((r) => r.slot);

/** Saves a request and books its time if it is open, not a possible conflict, and switched on. */
async function receive(env, e, source) {
  const s = await settings(env), now = clock();
  const row = {
    id: crypto.randomUUID(), ref: '', name: '', phone: '', email: '', topic: '', other: '', time: '', safe: '', slot: '', how: '', note: '', ...e, source, received: now.day,
  };
  const others = await all(env, 'SELECT id, name, other, phone, email, slot, status FROM enquiries');
  const clash = conflicts(row, others).length > 0;
  const number = waNumber(row.phone);
  const already = others.some((o) => o.status === BOOKED && o.slot > now.day && ((number && waNumber(o.phone) === number) || (row.email && o.email === row.email)));
  const open = row.slot && openSlots(s, await taken(env), now.day).includes(row.slot);
  const book = Boolean(open && !clash && !already && s.auto_confirm === 'Yes');
  const insert = (status) => run(env, `INSERT INTO enquiries (id, ref, source, received, status, name, phone, email, topic, other, time, safe, slot, how, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.id, row.ref, source, row.received, status, row.name, row.phone, row.email, row.topic, row.other, row.time, row.safe, row.slot, row.how, row.note);
  let booked = book;
  // Two people can ask in the same second: the database lets one in and the other waits for a person.
  try { await insert(book ? BOOKED : 'New'); } catch (err) { if (!book || !/one_consultation|enquiries\.slot/.test(err.message)) throw err; booked = false; await insert('New'); }
  await log(env, 'Booking agent', booked ? `Booked ${row.name} for ${row.slot} (${source})` : `New request from ${row.name} (${source})${clash ? ', possible conflict' : ''}`);
  return { ...row, booked, clash };
}

async function confirmByEmail(env, row, mail = {}) {
  if (!row.email || row.safe === 'I will contact you') return false;
  return tryEmail(env, { to: row.email, subject: row.booked ? 'Your consultation is confirmed' : 'We received your request', text: row.booked ? REPLIES.confirmed(row) : REPLIES.received(row), ...mail }, { intent: row.booked ? 'confirmed a booking' : 'receipt', auto: true });
}

async function tellFirm(env, row, sent) {
  const firstTask = row.clash ? `Check a possible conflict: ${row.name}` : row.booked ? (sent ? '' : `Confirm ${row.name} on WhatsApp or by phone for ${slotText(row.slot)}`) : `Reply to ${row.name}`;
  if (firstTask && row.safe !== 'I will contact you') await task(env, firstTask, clock().day, row.id);
  const s = await settings(env);
  await tryEmail(env, { to: s.report_to, subject: `${row.booked ? 'New booking' : 'New request'}: ${row.name}`, text: [`${row.name}${row.slot ? ` ${row.booked ? 'is booked for' : 'asked for'} ${slotText(row.slot)}` : ' sent an enquiry'}.`, row.clash ? 'POSSIBLE CONFLICT: check before replying.' : '', `Help needed: ${row.topic || 'not given'}`, `Safest way to reach them: ${row.safe || 'not given'}`, `Open the platform: ${env.PLATFORM_URL}`].filter(Boolean).join('\n') }, { intent: 'told the firm', auto: true });
}

/** From the website. Everything in it was typed by a stranger. */
async function websiteRequest(env, body, ip) {
  const d = {
    ref: trim(body.ref, 20), name: trim(body.name, 80), phone: trim(body.phone, 20), email: trim(body.email, 120).toLowerCase(), topic: trim(body.topic, 80),
    time: trim(body.time, 40), safe: trim(body.safe, 40), slot: trim(body.slot, 16), how: trim(body.how, 40),
  };
  if (!/^BBM-\d{6}-[A-Z0-9]{4,8}$/.test(d.ref) || !d.name || !waNumber(d.phone) || (d.slot && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(d.slot))) throw new Refused(400, 'Please check the name and phone number');
  if (d.email) try { d.email = address(d.email); } catch { throw new Refused(400, 'Please check the email address'); }
  if (!(await allow(env, `request:${await sha(ip)}`, 6, 60)) || !(await allow(env, 'request:everyone', 80, 1440))) throw new Refused(429, 'Too many requests. Please call 083 762 7112.');
  const before = await one(env, 'SELECT status FROM enquiries WHERE ref = ?', d.ref);
  if (before) return { confirmed: before.status === BOOKED, emailed: false };
  const row = await receive(env, d, 'website');
  const sent = row.email && (await allow(env, `mail:${row.email}`, 3, 1440)) ? await confirmByEmail(env, row) : false;
  await tellFirm(env, row, sent);
  return { confirmed: row.booked, emailed: sent };
}

// ---- The email agent ----

async function answer(env, mail, uid) {
  const why = ignoreReason(mail, env.MAIL_USER);
  if (why) { if (/mailer-daemon|postmaster/i.test(mail.email)) await log(env, 'Problem', `An email could not be delivered: ${mail.subject}`); return; }
  const s = await settings(env), now = clock(), id = crypto.randomUUID();
  const last = await one(env, "SELECT offer FROM messages WHERE address = ? AND direction = 'out' AND offer <> '' ORDER BY at DESC LIMIT 1", mail.email);
  const seen = understand(mail, last ? JSON.parse(last.offer) : []);
  const added = await run(env, "INSERT OR IGNORE INTO messages (id, uid, at, direction, address, name, subject, body, intent, status, urgent, message_id) VALUES (?, ?, ?, 'in', ?, ?, ?, ?, ?, 'waiting', ?, ?)",
    id, uid, now.at, mail.email, trim(mail.name, 80), trim(mail.subject, 200), mail.text, seen.intent, seen.urgent ? 1 : 0, trim(mail.messageId, 200));
  if (!added) return;
  const close = () => run(env, "UPDATE messages SET status = 'answered' WHERE id = ?", id);
  if (seen.urgent) await task(env, `URGENT email from ${mail.name || mail.email}`, now.day);

  let valid = true;
  try { address(mail.email); } catch { valid = false; }
  const today = await one(env, "SELECT COUNT(*) AS n FROM messages WHERE address = ? AND direction = 'out' AND status = 'automatic' AND at >= ?", mail.email, now.day);
  const may = valid && seen.intent !== 'suspect' && s.auto_reply === 'Yes' && today.n < 5;
  const reply = { to: mail.email, subject: /^re:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject || 'your email'}`, replyTo: mail.messageId };

  if (seen.booking && valid) {
    const b = seen.booking;
    const before = await one(env, 'SELECT * FROM enquiries WHERE ref = ?', b.ref);
    let row;
    if (before) {
      // A reference alone is not proof. Without the same phone number, a person checks before anything is said about the booking.
      if (waNumber(b.phone) !== waNumber(before.phone)) return;
      // The website already delivered this one. The email tells us where the confirmation may go.
      if (!before.email) await run(env, 'UPDATE enquiries SET email = ? WHERE id = ?', mail.email, before.id);
      row = { ...before, email: before.email || mail.email, booked: before.status === BOOKED };
      if (row.email !== mail.email) return;
    } else row = await receive(env, { ...b, email: mail.email }, 'email');
    const sent = may ? await confirmByEmail(env, row, reply) : false;
    if (!before) await tellFirm(env, row, sent);
    if (sent && !seen.urgent) await close();
    return;
  }
  if (seen.slot && may) {
    const row = await receive(env, { name: trim(mail.name, 80) || mail.email, email: mail.email, slot: seen.slot, topic: '', note: 'Chose this time by email' }, 'email');
    if (row.slot && !row.booked && !row.clash && s.auto_confirm === 'Yes') {
      const slots = openSlots(s, await taken(env), now.day).slice(0, 3);
      if (!slots.includes(row.slot) && await tryEmail(env, { ...reply, text: `That time is no longer open.\n\n${REPLIES.offer(mail.name, slots)}` }, { intent: 'offered times', auto: true, offer: JSON.stringify(slots) })) { await run(env, 'DELETE FROM enquiries WHERE id = ?', row.id); return void await close(); }
    }
    const sent = await confirmByEmail(env, row, reply);
    await tellFirm(env, row, sent);
    if (sent) await close();
    return;
  }
  if (seen.docs && may && s.auto_documents === 'Yes') {
    const docs = seen.docs.map((d) => makeDocument(d, {}, now.day));
    if (await tryEmail(env, { ...reply, text: REPLIES.documents(mail.name, docs), files: docs }, { intent: `sent ${docs.map((d) => d.title).join(', ')}`, auto: true })) {
      await log(env, 'Document agent', `Sent ${docs.map((d) => d.title).join(', ')} to ${mail.email}`);
      if (!seen.urgent) await close();
      return;
    }
  }
  if (seen.intent === 'wants a consultation' && may) {
    const slots = openSlots(s, await taken(env), now.day).slice(0, 3);
    if (await tryEmail(env, { ...reply, text: REPLIES.offer(mail.name, slots) }, { intent: 'offered times', auto: true, offer: JSON.stringify(slots) }) && slots.length && !seen.urgent) await close();
    return;
  }
  // Everything else waits for a person. The sender gets one receipt a day, and the AI prepares a draft.
  if (may && today.n === 0) await tryEmail(env, { ...reply, text: (seen.intent === 'claim' ? REPLIES.claim : REPLIES.receipt)(mail.name) }, { intent: 'receipt', auto: true });
  if (env.AI && seen.intent !== 'suspect') {
    try {
      const out = await env.AI.run(MODEL, { max_tokens: 350, messages: [{ role: 'system', content: DRAFT_PROMPT }, { role: 'user', content: `From: ${mail.name}\nSubject: ${mail.subject}\n\n${fresh(mail.text).slice(0, 3000)}` }] });
      const draft = out.response ?? out.choices?.[0]?.message?.content ?? '';
      if (typeof draft === 'string') await run(env, 'UPDATE messages SET draft = ? WHERE id = ?', draft.trim().slice(0, 3000), id);
    } catch (e) { await log(env, 'Problem', `No draft was prepared for an email: ${e.message}`); }
  }
}

export async function checkMail(env) {
  if (!env.MAIL_PASSWORD) return 'Email is not connected yet';
  const s = await settings(env);
  try {
    const connect = env.CONNECT ?? (await import('cloudflare:sockets')).connect;
    const { state, mail } = await readInbox(connect({ hostname: env.MAIL_HOST, port: 993 }, { secureTransport: 'on' }), env.MAIL_USER, env.MAIL_PASSWORD, s.mail_state ? JSON.parse(s.mail_state) : null);
    // Saved before answering: if something breaks, a message may wait for a person but is never answered twice.
    await save(env, 'mail_state', JSON.stringify(state));
    for (const m of mail) {
      try { await answer(env, m, `${state.validity}:${m.uid}`); } catch (e) { await log(env, 'Problem', `An email from ${m.email} needs a person: ${e.message}`); }
    }
    await save(env, 'mail_ok', clock().at); await save(env, 'mail_error', '');
    return `${mail.length} new`;
  } catch (e) {
    if (s.mail_error !== e.message) await log(env, 'Problem', `The mailbox could not be read: ${e.message}`);
    await save(env, 'mail_error', e.message.slice(0, 200));
    return e.message;
  }
}

// ---- Reminders and the daily report ----

async function remind(env, s, now) {
  if (s.auto_reminders !== 'Yes' || now.time < '09:00') return;
  const tomorrow = addDays(now.day, 1);
  for (const e of await all(env, 'SELECT * FROM enquiries WHERE status = ? AND reminded = 0 AND slot LIKE ? LIMIT 10', BOOKED, `${tomorrow}%`)) {
    await run(env, 'UPDATE enquiries SET reminded = 1 WHERE id = ?', e.id);
    if (e.safe === 'I will contact you') continue;
    if (!(e.email && await tryEmail(env, { to: e.email, subject: 'Your consultation tomorrow', text: REPLIES.reminder(e) }, { intent: 'sent a reminder', auto: true }))) await task(env, `Remind ${e.name} about ${slotText(e.slot)}`, now.day, e.id);
  }
}

export async function writeReport(env, day) {
  const s = `${day}%`;
  return report(day, {
    enquiries: await all(env, 'SELECT name, topic, source FROM enquiries WHERE received = ?', day),
    booked: await all(env, "SELECT id FROM log WHERE who = 'Booking agent' AND what LIKE 'Booked %' AND at LIKE ?", s),
    received: await all(env, "SELECT id FROM messages WHERE direction = 'in' AND at LIKE ?", s),
    sent: await all(env, "SELECT id FROM messages WHERE direction = 'out' AND intent NOT IN ('daily report', 'told the firm') AND at LIKE ?", s),
    documents: await all(env, "SELECT id FROM log WHERE who = 'Document agent' AND what LIKE 'Sent %' AND at LIKE ?", s),
    waiting: await all(env, "SELECT name, address, subject, urgent FROM messages WHERE direction = 'in' AND status = 'waiting' ORDER BY urgent DESC, at LIMIT 20"),
    unconfirmed: await all(env, "SELECT name, slot FROM enquiries WHERE status = 'New' AND safe <> 'I will contact you' ORDER BY received LIMIT 20"),
    next: await all(env, 'SELECT name, slot, how FROM enquiries WHERE status = ? AND slot > ? ORDER BY slot LIMIT 8', BOOKED, `${day} 23`),
    tasks: await all(env, "SELECT title, due FROM tasks WHERE done = '' AND due <= ? ORDER BY due LIMIT 20", day),
    problems: await all(env, "SELECT what FROM log WHERE who = 'Problem' AND at LIKE ? GROUP BY what LIMIT 10", s),
  });
}

/** Monday to Friday, once, from the chosen time. An email that fails is tried again until midnight. */
async function dailyReport(env, s, now) {
  if (now.weekday < 1 || now.weekday > 5 || now.time < s.report_time) return;
  let saved = await one(env, 'SELECT * FROM reports WHERE day = ?', now.day);
  if (!saved) {
    const body = await writeReport(env, now.day);
    await run(env, 'INSERT OR IGNORE INTO reports (day, body) VALUES (?, ?)', now.day, body);
    await log(env, 'Report agent', 'Wrote the daily report');
    saved = { body, emailed: 0 };
  }
  if (!saved.emailed && await tryEmail(env, { to: s.report_to, subject: `BBM Legal daily report, ${now.day}`, text: `${saved.body}\n\nOpen the platform: ${env.PLATFORM_URL}` }, { intent: 'daily report', auto: true })) await run(env, 'UPDATE reports SET emailed = 1 WHERE day = ?', now.day);
}

export async function tick(env, ms = Date.now()) {
  await checkMail(env);
  const s = await settings(env), now = clock(ms);
  await remind(env, s, now);
  await dailyReport(env, s, now);
  await run(env, 'DELETE FROM hits WHERE at < ?', ms - 864e5);
  await run(env, 'DELETE FROM sessions WHERE expires < ?', ms);
}

// ---- Sign-in ----

const cookie = (value, age) => `__Host-bbm=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;

async function signedIn(request, env) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-bbm=([a-f0-9]{64})/)?.[1];
  // Tied to the password, so changing the password signs everyone out.
  return Boolean(token && env.PLATFORM_PASSWORD && await one(env, 'SELECT hash FROM sessions WHERE hash = ? AND expires > ?', await sha(`${token}:${env.PLATFORM_PASSWORD}`), Date.now()));
}

async function signIn(env, body, ip) {
  if (!env.PLATFORM_PASSWORD || env.PLATFORM_PASSWORD.length < 12) throw new Refused(503, 'The platform password has not been set yet.');
  if (!(await allow(env, `login:${await sha(ip)}`, 8, 15)) || !(await allow(env, 'login:everyone', 60, 15))) throw new Refused(429, 'Too many tries. Wait 15 minutes.');
  // Hashing both first makes the comparison take the same time whatever was typed.
  if ((await sha(String(body.password ?? ''))) !== (await sha(env.PLATFORM_PASSWORD))) { await log(env, 'Sign-in', 'Wrong password'); throw new Refused(401, 'That password is not right.'); }
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await run(env, 'INSERT INTO sessions (hash, expires) VALUES (?, ?)', await sha(`${token}:${env.PLATFORM_PASSWORD}`), Date.now() + 12 * 36e5);
  await log(env, 'Sign-in', 'Signed in');
  return json({ ok: true }, 200, { 'set-cookie': cookie(token, 12 * 3600) });
}

// ---- Routes ----

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const GUARD = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'strict-transport-security': 'max-age=31536000', 'x-robots-tag': 'noindex',
};
const OPEN = new Set(['/login.html', '/login.js', '/glass.css', '/app.css', '/logo.svg']);
const FIELDS = { status: 30, name: 80, phone: 20, email: 120, topic: 80, other: 80, time: 40, safe: 40, slot: 16, how: 40, follow: 10, note: 300 };

function clean(body) {
  const d = {};
  for (const [k, n] of Object.entries(FIELDS)) if (k in body) d[k] = trim(body[k], n);
  if ('status' in d && !STATUSES.includes(d.status)) throw new Refused(400, 'Unknown stage');
  if (d.slot) { d.slot = d.slot.replace('T', ' '); if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(d.slot)) throw new Refused(400, 'Please check the consultation time'); }
  if (d.email) try { d.email = address(d.email); } catch (e) { throw new Refused(400, e.message); }
  if ('name' in d && !d.name) throw new Refused(400, 'A name is needed');
  return d;
}

async function change(env, id, body) {
  const d = clean(body), keys = Object.keys(d);
  const before = await one(env, 'SELECT * FROM enquiries WHERE id = ?', id);
  if (!before) throw new Refused(404, 'That person is no longer on the desk');
  if (!keys.length) return;
  if ('slot' in d && d.slot !== before.slot) { keys.push('reminded'); d.reminded = 0; }
  try { await run(env, `UPDATE enquiries SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => d[k]), id); }
  catch (e) { if (/one_consultation|enquiries\.slot/.test(e.message)) throw new Refused(409, 'That time is already booked for someone else'); throw e; }
  if (d.status === BOOKED && before.status !== BOOKED) await log(env, 'Booking agent', `Booked ${d.name ?? before.name} for ${d.slot ?? before.slot}`);
}

async function api(request, env, path) {
  const body = request.method === 'GET' ? {} : await request.json().catch(() => { throw new Refused(400, 'That could not be read'); });
  const [, , what, id, action] = path.split('/');
  const route = `${request.method} ${what}`;
  if (route === 'GET state') {
    const s = await settings(env), now = clock();
    return json({
      today: now.day, open: openSlots(s, await taken(env), now.day).slice(0, 60), mailbox: { on: Boolean(env.MAIL_PASSWORD), user: env.MAIL_USER, ok: s.mail_ok ?? '', error: s.mail_error ?? '' },
      settings: Object.fromEntries([...SWITCHES, 'times', 'closed', 'report_time', 'report_to'].map((k) => [k, s[k] ?? ''])),
      documents: DOCUMENTS.map(({ id: i, title, fields, auto }) => ({ id: i, title, fields, auto: Boolean(auto) })),
      enquiries: await all(env, 'SELECT * FROM enquiries ORDER BY received DESC LIMIT 500'),
      messages: await all(env, 'SELECT id, at, direction, address, name, subject, body, intent, status, draft, urgent FROM messages ORDER BY at DESC LIMIT 150'),
      tasks: await all(env, "SELECT * FROM tasks WHERE done = '' OR done = ? ORDER BY due LIMIT 200", now.day),
      reports: await all(env, 'SELECT * FROM reports ORDER BY day DESC LIMIT 30'), log: await all(env, 'SELECT at, who, what FROM log ORDER BY id DESC LIMIT 60'),
    });
  }
  if (route === 'POST enquiries') {
    const d = clean({ ...body, name: body.name ?? '' });
    const ref = /^BBM-[\w-]{4,20}$/.test(body.ref ?? '') ? body.ref : '';
    if (ref && await one(env, 'SELECT id FROM enquiries WHERE ref = ?', ref)) throw new Refused(409, `${ref} is already on the desk`);
    const newId = crypto.randomUUID();
    await run(env, "INSERT INTO enquiries (id, ref, source, received, name) VALUES (?, ?, 'desk', ?, ?)", newId, ref, clock().day, d.name);
    try { await change(env, newId, d); } catch (e) { await run(env, 'DELETE FROM enquiries WHERE id = ?', newId); throw e; }
    return json({ ok: true, id: newId });
  }
  if (route === 'PATCH enquiries') { await change(env, id, body); return json({ ok: true }); }
  if (route === 'DELETE enquiries') {
    const gone = await one(env, 'SELECT email FROM enquiries WHERE id = ?', id);
    if (gone?.email) await run(env, 'DELETE FROM messages WHERE address = ?', gone.email);
    await run(env, 'DELETE FROM tasks WHERE enquiry = ?', id); await run(env, 'DELETE FROM enquiries WHERE id = ?', id);
    return json({ ok: true });
  }
  if (route === 'POST enquiries-confirm') {
    const e = await one(env, 'SELECT * FROM enquiries WHERE id = ?', id);
    if (!e?.slot || !e.email) throw new Refused(400, 'This person needs an email address and a consultation time');
    if (e.safe === 'I will contact you') throw new Refused(409, 'This person asked not to be contacted');
    await change(env, id, { status: BOOKED });
    await email(env, { to: e.email, subject: 'Your consultation is confirmed', text: REPLIES.confirmed(e) }, { intent: 'confirmed a booking' });
    return json({ ok: true });
  }
  if (route === 'POST messages') {
    const m = await one(env, "SELECT * FROM messages WHERE id = ? AND direction = 'in'", id);
    if (!m) throw new Refused(404, 'That email is no longer here');
    if (action === 'send') {
      const text = trim(body.text, 6000);
      if (!text) throw new Refused(400, 'Write a reply first');
      if (!(await run(env, "UPDATE messages SET status = 'sending' WHERE id = ? AND status = 'waiting'", id))) throw new Refused(409, 'This email was already dealt with');
      try { await email(env, { to: m.address, subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, text, replyTo: m.message_id }, { intent: 'reply' }); }
      catch (e) { await run(env, "UPDATE messages SET status = 'waiting', draft = ? WHERE id = ?", text, id); throw e; }
    }
    await run(env, 'UPDATE messages SET status = ? WHERE id = ?', action === 'send' ? 'answered' : 'closed', id);
    return json({ ok: true });
  }
  if (route === 'POST tasks') { if (!trim(body.title, 200)) throw new Refused(400, 'Write the task first'); await task(env, body.title, /^\d{4}-\d{2}-\d{2}$/.test(body.due ?? '') ? body.due : clock().day); return json({ ok: true }); }
  if (route === 'PATCH tasks') { await run(env, 'UPDATE tasks SET done = ? WHERE id = ?', body.done ? clock().day : '', id); return json({ ok: true }); }
  if (route === 'POST documents') {
    const doc = (() => { try { return makeDocument(body.id, body.fields, clock().day); } catch (e) { throw new Refused(400, e.message); } })();
    if (!body.to) { await log(env, 'Document agent', `Made ${doc.title}`); return new Response(doc.bytes, { headers: { 'content-type': doc.type, 'content-disposition': `attachment; filename="${doc.name}"`, 'cache-control': 'no-store' } }); }
    await email(env, { to: body.to, subject: `${doc.title} from BBM Legal`, text: `Good day,\n\nPlease find attached: ${doc.title}.\n\nBBM Legal\n083 762 7112`, files: [doc] }, { intent: `sent ${doc.title}` });
    await log(env, 'Document agent', `Sent ${doc.title} to ${trim(body.to, 120)}`);
    return json({ ok: true });
  }
  if (route === 'POST settings') {
    const v = trim(body.value, 1500), k = body.key;
    const ok = SWITCHES.includes(k) ? /^(Yes|No)$/.test(v) : k === 'times' ? list(v).length > 0 && list(v).every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
      : k === 'closed' ? list(v).every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t))) : k === 'report_time' ? /^([01]\d|2[0-3]):[0-5]\d$/.test(v) : k === 'report_to' ? Boolean(address(v)) : false;
    if (!ok) throw new Refused(400, 'Please check that setting');
    await save(env, k, v); await log(env, 'Settings', `${k.replace('_', ' ')} changed`);
    return json({ ok: true });
  }
  if (route === 'POST mail') return json({ ok: true, result: await checkMail(env) });
  if (route === 'POST report') { const day = clock().day; return json({ ok: true, body: await writeReport(env, day) }); }
  throw new Refused(404, 'Not found');
}

async function handle(request, env) {
  const url = new URL(request.url), path = url.pathname;
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  if (path.startsWith('/api/public/')) {
    const origin = request.headers.get('origin') ?? '';
    const cors = list(env.WEBSITES).includes(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : { vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    try {
      if (path === '/api/public/times' && request.method === 'GET') { const s = await settings(env); return json({ times: list(s.times), closed: list(s.closed), taken: await taken(env) }, 200, cors); }
      if (path === '/api/public/requests' && request.method === 'POST') {
        if (!cors['access-control-allow-origin']) throw new Refused(403, 'Not allowed');
        const text = await request.text();
        if (text.length > 4000) throw new Refused(413, 'Too long');
        let body; try { body = JSON.parse(text); } catch { throw new Refused(400, 'That could not be read'); }
        return json(await websiteRequest(env, body ?? {}, ip), 200, cors);
      }
      throw new Refused(404, 'Not found');
    } catch (e) { if (!(e instanceof Refused)) console.error(e); return json({ error: e instanceof Refused ? e.message : 'Something went wrong. Please call 083 762 7112.' }, e.status ?? 500, cors); }
  }
  if (path.startsWith('/api/')) {
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) throw new Refused(403, 'Not allowed');
    if (path === '/api/login' && request.method === 'POST') return signIn(env, await request.json().catch(() => ({})), ip);
    if (!(await signedIn(request, env))) throw new Refused(401, 'Please sign in');
    if (path === '/api/logout') { const t = request.headers.get('cookie').match(/__Host-bbm=([a-f0-9]{64})/)[1]; await run(env, 'DELETE FROM sessions WHERE hash = ?', await sha(`${t}:${env.PLATFORM_PASSWORD}`)); return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) }); }
    return api(request, env, path);
  }
  if (!OPEN.has(path) && !(await signedIn(request, env))) return new Response(null, { status: 302, headers: { location: '/login.html' } });
  return env.ASSETS.fetch(path === '/' ? new Request(new URL('/index.html', url), request) : request);
}

export default {
  async fetch(request, env) {
    let res;
    try { res = await handle(request, env); } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      res = json({ error: e instanceof Refused ? e.message : `That did not work: ${e.message}` }, e.status ?? 500);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(GUARD)) out.headers.set(k, v);
    return out;
  },
  async scheduled(event, env) { await tick(env, event.scheduledTime); },
};
