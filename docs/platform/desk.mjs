/**
 * The platform without a server: the same requests the screens make, answered from one object that the page keeps locked.
 * It prepares messages. A person sends them from their own WhatsApp or email app.
 */
import { addDays, clock, list, openSlots, REPLIES, report, understand } from './agent.mjs';
import { DOCUMENTS, makeDocument } from './documents.mjs';
import { STATUSES, conflicts, slotText } from './enquiries.mjs';

const BOOKED = 'Consultation booked';
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;
const FIELDS = { ref: 24, status: 30, name: 80, phone: 20, email: 120, topic: 80, other: 80, time: 40, safe: 40, slot: 16, how: 40, follow: 10, note: 300 };
const trim = (v, n) => String(v ?? '').trim().slice(0, n);

export const blank = () => ({
  enquiries: [], messages: [], tasks: [], reports: [], log: [],
  settings: { times: '09:00, 11:00, 14:00', closed: '2026-12-21, 2026-12-22, 2026-12-23, 2026-12-24, 2026-12-28, 2026-12-29, 2026-12-30, 2026-12-31', report_time: '17:00', report_to: 'info@bbcmsummons.co.za' },
});

const log = (st, now, who, what) => { st.log.unshift({ at: now.at, who, what: trim(what, 300) }); st.log.length = Math.min(st.log.length, 1500); };
const task = (st, now, title, due) => st.tasks.push({ id: crypto.randomUUID(), created: now.day, title: trim(title, 200), due, done: '' });
const taken = (st) => st.enquiries.filter((e) => e.status === BOOKED && e.slot).map((e) => e.slot);
const free = (st, now) => openSlots(st.settings, taken(st), now.day);

function clean(body) {
  const d = {};
  for (const [k, n] of Object.entries(FIELDS)) if (k in body) d[k] = trim(body[k], n);
  if ('status' in d && !STATUSES.includes(d.status)) throw new Error('Unknown stage');
  if (d.slot) { d.slot = d.slot.replace('T', ' '); if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(d.slot)) throw new Error('Please check the consultation time'); }
  if (d.email && !EMAIL.test(d.email)) throw new Error('That is not an email address');
  if ('name' in d && !d.name) throw new Error('A name is needed');
  return d;
}

function put(st, now, e, d) {
  const next = { ...e, ...d };
  if (next.status === BOOKED && next.slot && st.enquiries.some((o) => o.id !== e.id && o.status === BOOKED && o.slot === next.slot)) throw new Error('That time is already booked for someone else');
  if (next.status === BOOKED && e.status !== BOOKED) log(st, now, 'Booking agent', `Booked ${next.name} for ${next.slot || 'a time to be set'}`);
  if (next.slot !== e.slot) next.reminded = false;
  return Object.assign(e, next);
}

function add(st, now, body, source) {
  const d = clean({ ...body, name: body.name ?? '' });
  if (d.ref && st.enquiries.some((o) => o.ref === d.ref)) throw new Error(`${d.ref} is already on the desk`);
  const e = { ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, ''])), id: crypto.randomUUID(), source, received: /^\d{4}-\d{2}-\d{2}$/.test(body.received ?? '') ? body.received : now.day, status: 'New' };
  put(st, now, e, d);
  st.enquiries.push(e);
  log(st, now, 'Desk', `Added ${e.name}`);
  return e;
}

/** A person is about to send it, so it must not say it is automatic. */
const personal = (text) => text.replace("This is an automatic reply from the firm's digital assistant. It is not legal advice. ", '');

/** Works out what a pasted email wants and prepares the reply. Anything unusual gets no draft, only a person. */
function readEmail(st, now, body) {
  const mail = { headers: {}, email: trim(body.email, 120).toLowerCase(), name: trim(body.name, 80), subject: trim(body.subject, 200), text: trim(body.text, 6000) };
  if (!EMAIL.test(mail.email)) throw new Error('Type the email address it came from');
  if (!mail.text) throw new Error('Paste the email first');
  const last = st.messages.find((m) => m.address === mail.email && m.offer);
  const seen = understand(mail, last?.offer ?? []);
  const m = { id: crypto.randomUUID(), at: now.at, direction: 'in', address: mail.email, name: mail.name, subject: mail.subject, body: mail.text, intent: seen.intent, status: 'waiting', draft: '', urgent: seen.urgent, offer: null, docs: seen.docs ?? [], book: '' };
  const wanted = seen.booking ?? (seen.slot && { name: mail.name || mail.email, slot: seen.slot });
  if (wanted) {
    const person = st.enquiries.find((e) => wanted.ref && e.ref === wanted.ref) ?? add(st, now, { ...wanted, email: mail.email }, 'email');
    const clash = conflicts(person, st.enquiries).length > 0;
    if (clash) task(st, now, `Check a possible conflict: ${person.name}`, now.day);
    const bookable = person.slot && !clash && person.status !== BOOKED && free(st, now).includes(person.slot);
    if (bookable) m.book = person.id;
    m.draft = bookable ? REPLIES.confirmed(person) : REPLIES.received(person);
  } else if (seen.docs) m.draft = REPLIES.documents(mail.name, seen.docs.map((id) => DOCUMENTS.find((d) => d.id === id)));
  else if (seen.intent === 'wants a consultation') { m.offer = free(st, now).slice(0, 3); m.draft = REPLIES.offer(mail.name, m.offer); }
  else m.draft = REPLIES.receipt(mail.name);
  m.draft = personal(m.draft);
  if (seen.urgent) task(st, now, `URGENT email from ${mail.name || mail.email}`, now.day);
  st.messages.unshift(m);
  return m;
}

export function writeReport(st, day) {
  const on = (x) => x.at.startsWith(day), logged = (who, what) => st.log.filter((l) => on(l) && l.who === who && l.what.startsWith(what));
  return report(day, {
    enquiries: st.enquiries.filter((e) => e.received === day), booked: logged('Booking agent', 'Booked '), documents: logged('Document agent', 'Sent '),
    received: st.messages.filter((m) => on(m) && m.direction === 'in'), sent: st.messages.filter((m) => on(m) && m.direction === 'out'),
    waiting: st.messages.filter((m) => m.direction === 'in' && m.status === 'waiting').sort((a, b) => b.urgent - a.urgent).slice(0, 20),
    unconfirmed: st.enquiries.filter((e) => e.status === 'New' && e.safe !== 'I will contact you').slice(0, 20),
    next: st.enquiries.filter((e) => e.status === BOOKED && e.slot > `${day} 23`).sort((a, b) => (a.slot < b.slot ? -1 : 1)).slice(0, 8),
    tasks: st.tasks.filter((t) => !t.done && t.due <= day).slice(0, 20), problems: [],
  });
}

/** What is due now: a reminder task the day before, and the weekday report once its time has come. Says if anything changed. */
export function tick(st, ms = Date.now()) {
  const now = clock(ms);
  let changed = false;
  for (const e of st.enquiries) if (e.status === BOOKED && !e.reminded && e.slot.startsWith(addDays(now.day, 1)) && e.safe !== 'I will contact you') { e.reminded = changed = true; task(st, now, `Remind ${e.name} about ${slotText(e.slot)}`, now.day); }
  if (now.weekday >= 1 && now.weekday <= 5 && now.time >= st.settings.report_time && !st.reports.some((r) => r.day === now.day)) { st.reports.unshift({ day: now.day, body: writeReport(st, now.day), emailed: 1 }); log(st, now, 'Report agent', 'Wrote the daily report'); changed = true; }
  return changed;
}

export function handle(st, method, path, body = {}, ms = Date.now()) {
  const now = clock(ms), [what, id, action] = path.split('/'), route = `${method} ${what}`;
  const find = (all) => all.find((x) => x.id === id) ?? (() => { throw new Error('That is no longer here'); })();
  if (route === 'GET state') return structuredClone({ ...st, local: true, today: now.day, open: free(st, now).slice(0, 60), mailbox: { on: false, user: 'info@bbcmsummons.co.za' }, log: st.log.slice(0, 60), tasks: st.tasks.filter((t) => !t.done || t.done === now.day).sort((a, b) => (a.due < b.due ? -1 : 1)), documents: DOCUMENTS.map(({ id: i, title, fields, auto }) => ({ id: i, title, fields, auto: Boolean(auto) })) });
  if (route === 'POST enquiries') return { id: add(st, now, body, 'desk').id };
  if (route === 'PATCH enquiries') { put(st, now, find(st.enquiries), clean(body)); return {}; }
  if (route === 'DELETE enquiries') { const gone = find(st.enquiries); st.enquiries = st.enquiries.filter((e) => e !== gone); if (gone.email) st.messages = st.messages.filter((m) => m.address !== gone.email); st.tasks = st.tasks.filter((t) => !t.title.includes(gone.name)); st.log = st.log.filter((l) => !l.what.includes(gone.name)); return {}; }
  if (route === 'POST messages' && !id) return { intent: readEmail(st, now, body).intent };
  if (route === 'POST messages') {
    const m = find(st.messages);
    if (m.status !== 'waiting') throw new Error('This email was already dealt with');
    if (action === 'send') {
      if (m.book) { const e = st.enquiries.find((x) => x.id === m.book); if (e) put(st, now, e, { status: BOOKED }); }
      st.messages.unshift({ ...m, id: crypto.randomUUID(), at: now.at, direction: 'out', body: trim(body.text, 6000), status: 'sent', draft: '', urgent: false, offer: m.offer });
      if (m.docs.length) log(st, now, 'Document agent', `Sent ${m.docs.length === 1 ? 'a form' : 'forms'} to ${m.address}`);
    }
    m.status = action === 'send' ? 'answered' : 'closed';
    return {};
  }
  if (route === 'POST tasks') { if (!trim(body.title, 200)) throw new Error('Write the task first'); task(st, now, body.title, /^\d{4}-\d{2}-\d{2}$/.test(body.due ?? '') ? body.due : now.day); return {}; }
  if (route === 'PATCH tasks') { find(st.tasks).done = body.done ? now.day : ''; return {}; }
  if (route === 'POST documents') { const doc = makeDocument(body.id, body.fields, now.day); log(st, now, 'Document agent', `Made ${doc.title}`); return doc; }
  if (route === 'POST settings') {
    const v = trim(body.value, 1500), k = body.key;
    const ok = k === 'times' ? list(v).length > 0 && list(v).every((t) => TIME.test(t)) : k === 'closed' ? list(v).every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t))) : k === 'report_time' ? TIME.test(v) : k === 'report_to' && EMAIL.test(v);
    if (!ok) throw new Error('Please check that setting');
    st.settings[k] = v;
    return {};
  }
  if (route === 'POST report') return { body: writeReport(st, now.day) };
  throw new Error('Not found');
}
