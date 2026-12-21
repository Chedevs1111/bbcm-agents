// The platform's screens. Everything on them came from strangers' emails and forms, so it is only ever added as text, never as HTML.
import { api, backup, changePassword, demo, ready, restore, signOut } from './api.js?v=5';
import { AUTOMATIC, FOLLOW, QUICK, fill, suggest } from './whatsapp.mjs';
import { MAILBOXES } from './mailboxes.mjs';
import { STATUSES, canUse, conflicts, doubleBooked, readEnquiry, slotText, toCsv, toIcs, waNumber } from './enquiries.mjs';

const $ = (id) => document.getElementById(id);
const BOOKED = 'Consultation booked';
const make = (tag, props = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k.startsWith('aria-')) el.setAttribute(k, v); else el[k] = v; el.append(...kids.flat().filter(Boolean)); return el; };
const pane = (cls, ...kids) => make('section', { className: `pane ${cls}` }, ...kids);
const button = (text, onclick, main) => { const b = make('button', { type: 'button', className: main ? 'main' : '', textContent: text }); b.onclick = () => act(b, () => onclick(b)); return b; };
const field = (label, props, tag = 'input') => make('label', {}, label, make(tag, props));
const list = (items, empty) => items.length ? make('ul', { className: 'list' }, ...items.map((i) => make('li', {}, i))) : make('p', { className: 'hint', textContent: empty });
const first = (name) => name.split(' ')[0];

let s, quiet;
const view = $('view');
const say = (text) => { $('said').textContent = text; $('said').hidden = false; clearTimeout(quiet); quiet = setTimeout(() => { $('said').hidden = true; }, 7000); };

async function act(b, work) { b.disabled = true; try { await work(); } catch (e) { say(e.message); } b.disabled = false; }
async function change(method, path, body, done) { await api(method, path, body ?? {}); await load(); if (done) say(done); }
const save = (name, blob) => { const a = make('a', { download: name, href: URL.createObjectURL(blob) }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
// Without a server a person sends from their own email app. Long messages do not fit in its link, so they go through the clipboard.
async function mailTo(to, subject, text) {
  if (demo) { say(`Demonstration: nothing is sent. This would open your email app with the message to ${to} ready.`); return; }
  const long = text.length > 1500;
  if (long) await navigator.clipboard.writeText(text);
  location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(long ? '' : text)}`;
  say(long ? 'Copied. Paste it into the email that opened.' : 'Check the email that opened, then press send there.');
}
const head = (title, text, ...more) => make('div', { className: 'head' }, make('div', {}, make('h1', { textContent: title }), make('p', { textContent: text })), ...more);

const waiting = () => s.messages.filter((m) => m.direction === 'in' && m.status === 'waiting');
const upcoming = () => s.enquiries.filter((e) => e.status === BOOKED && e.slot.slice(0, 10) >= s.today).sort((a, b) => (a.slot < b.slot ? -1 : 1));
const due = () => s.tasks.filter((t) => !t.done && t.due <= s.today);
const isDue = (e) => e.follow && e.follow <= s.today && !['Client', 'Closed'].includes(e.status);

// ---- Today ----
function today() {
  const stat = (n, text, tab) => { const b = make('button', { type: 'button' }, make('b', { textContent: n }), make('span', { textContent: text })); b.onclick = () => { location.hash = tab; }; return b; };
  const title = make('input', { placeholder: 'Add a task', maxLength: 200, 'aria-label': 'New task' }), when = make('input', { type: 'date', value: s.today, 'aria-label': 'Due date' });
  const add = make('form', { className: 'inline' }, title, when, make('button', { textContent: 'Add' }));
  add.onsubmit = (e) => { e.preventDefault(); act(add.lastChild, () => change('POST', 'tasks', { title: title.value, due: when.value }, 'Task added.')); };
  const box = s.mailbox;
  const next = upcoming();
  return [
    head('Today', slotText(`${s.today} 00:00`).replace(' at 00:00', ''), s.local ? button('All platforms', () => { location.href = '../members.html'; }) : '', s.local && !demo ? button('See how it works', () => { location.href = './?demo'; }) : ''),
    s.local ? null : make('p', { className: box.on && !box.error ? 'ok' : 'warn', textContent: !box.on ? `Email is not connected yet, so nothing is read or sent from ${box.user}.` : box.error ? `The mailbox could not be read: ${box.error}` : `Email agent is on. Last checked ${box.ok || 'not yet'}.` }),
    make('div', { className: 'stats' }, stat(s.enquiries.filter((e) => e.status === 'New').length, 'new people to answer', 'desk'), stat(waiting().length, 'emails for a person', 'email'), stat(next.length, 'consultations ahead', 'desk'), stat(due().length, 'tasks due', 'today')),
    make('div', { className: 'grid' },
      pane('a', make('h2', { textContent: 'Tasks' }), add, list(s.tasks.map((t) => {
        const tick = make('input', { type: 'checkbox', checked: Boolean(t.done) });
        tick.onchange = () => act(tick, () => change('PATCH', `tasks/${t.id}`, { done: tick.checked }));
        return make('label', { className: `task${t.done ? ' done' : ''}` }, tick, make('span', { textContent: t.title }, make('small', { className: !t.done && t.due < s.today ? 'warn' : '', textContent: t.due ? `Due ${t.due}` : '' })));
      }), 'Nothing to do.')),
      pane('b', make('h2', { textContent: 'Next consultations' }), list(next.slice(0, 8).map((e) => make('div', {}, e.name, make('small', { textContent: `${slotText(e.slot)}${e.how ? `, ${e.how}` : ''}` }))), 'None booked.')),
      pane('full', make('h2', { textContent: 'What the agents did' }), list(s.log.slice(0, 20).map((l) => make('div', { className: l.who === 'Problem' ? 'warn' : '' }, l.what, make('small', { textContent: `${l.who}, ${l.at}` }))), 'Nothing yet.'))),
  ];
}

// ---- Desk ----
const REPLIES = {
  'First reply': (n) => `Good day ${n}, this is BBM Legal. Thank you for your message. When would suit you for a call about the matter?`,
  'Confirm the time': (n, e) => `Good day ${n}, this is BBM Legal. Your consultation is confirmed for ${slotText(e.slot)}${e.how ? `, by ${e.how.toLowerCase().replace('whatsapp', 'WhatsApp')}` : ''}. Please have the names of both sides and the case number ready, if there is one.`,
  'Offer open times': (n) => `Good day ${n}, this is BBM Legal. These times are open: ${s.open.slice(0, 3).map(slotText).join('; ')}. Which suits you?`,
  'Remind about the consultation': (n, e) => `Good day ${n}, this is BBM Legal. A reminder of your consultation on ${slotText(e.slot)}. Please reply if you need to change it.`,
  'Ask for documents': (n) => `Good day ${n}, this is BBM Legal. Please send us the names of both sides, who represents each of them, the court and case number, and a short list of what is in dispute.`,
  'Follow up': (n) => `Good day ${n}, this is BBM Legal. We are following up on your enquiry. Would you still like us to help with this matter?`,
};

function card(e) {
  const use = canUse(e.safe), to = waNumber(e.phone), clash = conflicts(e, s.enquiries), full = doubleBooked(e, s.enquiries);
  const set = (key, fix = (v) => v) => (ev) => act(ev.target, () => change('PATCH', `enquiries/${e.id}`, { [key]: fix(ev.target.value) }).catch(async (err) => { await load(); throw err; }));
  const stage = make('select', { onchange: set('status') }, ...STATUSES.map((t) => make('option', { textContent: t, selected: t === e.status })));
  const p = (text, cls = '') => text && make('p', { className: cls, textContent: text });
  const acts = make('div', { className: 'acts' });
  if (use.whatsapp && to) {
    const pick = make('select', { 'aria-label': `Message for ${e.name}` }, ...Object.keys(REPLIES).filter((r) => e.slot || !/^(Confirm|Remind)/.test(r)).map((r) => make('option', { textContent: r })));
    if (e.slot) pick.value = e.status === BOOKED ? 'Remind about the consultation' : full.length ? 'Offer open times' : 'Confirm the time';
    const go = button('Open WhatsApp', async () => {
      if (demo) { const text = REPLIES[pick.value](first(e.name), e); if (pick.value === 'Confirm the time') await change('PATCH', `enquiries/${e.id}`, { status: BOOKED }); say(`Demonstration: nothing is sent. WhatsApp would open with: ${text}`); return; }
      const url = `https://wa.me/${to}?text=${encodeURIComponent(REPLIES[pick.value](first(e.name), e))}`;
      // The tab must open on the click itself, or the browser blocks it. It is sent to WhatsApp only once the booking is saved.
      const tab = open('', '_blank'); if (tab) tab.opener = null;
      try { if (pick.value === 'Confirm the time') await change('PATCH', `enquiries/${e.id}`, { status: BOOKED }); } catch (err) { tab?.close(); throw err; }
      if (tab) tab.location.href = url; else location.href = url;
    }, true);
    acts.append(pick, go);
  }
  if (use.call && to) acts.append(demo ? button('Call', () => say('Demonstration: nobody is called.')) : make('a', { className: 'do', href: `tel:+${to}`, textContent: 'Call' }));
  if (s.local && e.slot && e.email && e.safe !== 'I will contact you') acts.append(button('Confirm by email', async () => { if (e.status !== BOOKED) await change('PATCH', `enquiries/${e.id}`, { status: BOOKED }); await mailTo(e.email, 'Your consultation is confirmed', `${REPLIES['Confirm the time'](first(e.name), e)}\n\nBBM Legal\n083 762 7112`); }));
  if (e.slot && e.email && e.safe !== 'I will contact you' && s.mailbox.on) acts.append(button('Confirm by email', () => { if (confirm(`Email ${e.email} to confirm ${slotText(e.slot)}?`)) return change('POST', `enquiries-confirm/${e.id}`, {}, 'Confirmation sent.'); }));
  if (e.slot) acts.append(button('Add to calendar', () => save(`consultation-${e.slot.replace(/[ :]/g, '-')}.ics`, new Blob([toIcs(e)], { type: 'text/calendar' }))));
  acts.append(button('Delete', () => { if (confirm(`Delete ${e.name}, with their emails and tasks? This cannot be undone.`)) return change('DELETE', `enquiries/${e.id}`, {}, 'Deleted.'); }));
  return make('article', { className: 'pane item' }, make('b', { textContent: e.name }), p([e.want, e.topic, e.progress, e.area, e.firm, e.ref, `${e.source}, ${e.received}`].filter(Boolean).join(' · ')),
    clash.length && p(`Possible conflict with ${clash.map((c) => c.name).join(', ')}. Check before replying.`, 'warn'),
    e.safe && e.safe !== 'WhatsApp or phone' && p(e.safe === 'I will contact you' ? 'Do not contact. They will contact you.' : `Contact by ${e.safe.replace('only', '').trim()} only.`, 'warn'),
    e.slot && p(`${e.status === BOOKED ? 'Booked' : 'Wants'} ${slotText(e.slot)}${e.how ? ` (${e.how})` : ''}`, 'slot'), full.length && p(`Time already booked for ${full.map((c) => c.name).join(', ')}.`, 'warn'),
    p([e.phone, e.email].filter(Boolean).join(' · ')), e.attorney && p(`Allocated to ${s.attorneys.find((a) => a.id === e.attorney)?.name ?? 'an attorney'}`), e.phone && !to && p('Check the phone number.', 'warn'), e.time && p(`Best time: ${e.time}`), p(e.note), isDue(e) && p('Follow up now.', 'warn'),
    make('label', {}, 'Stage', stage),
    make('details', {}, make('summary', { textContent: 'Change details' }), field('Consultation', { type: 'datetime-local', value: e.slot.replace(' ', 'T'), onchange: set('slot', (v) => v.replace('T', ' ')) }), field('Follow up on', { type: 'date', value: e.follow, onchange: set('follow') }), field('Email', { type: 'email', value: e.email, onchange: set('email') }), field('Law firm', { value: e.firm ?? '', maxLength: 80, onchange: set('firm') }), field('Court or area', { value: e.area ?? '', maxLength: 60, onchange: set('area') }), field('Other party', { value: e.other, maxLength: 80, onchange: set('other') }), field('Note', { value: e.note, maxLength: 300, onchange: set('note') })),
    acts);
}

let search = '';
function desk() {
  const board = make('div', { id: 'board' });
  const draw = () => {
    const shown = s.enquiries.filter((e) => [e.name, e.phone, e.email, e.topic, e.ref, e.note, e.other].join(' ').toLowerCase().includes(search.toLowerCase().trim()));
    board.replaceChildren(...STATUSES.map((t) => { const here = shown.filter((e) => e.status === t).sort((a, b) => ((a.slot || a.follow || '9') < (b.slot || b.follow || '9') ? -1 : 1)); return make('section', { className: 'col' }, make('h3', { textContent: `${t} (${here.length})` }), ...here.map(card)); }));
  };
  const find = make('input', { type: 'search', placeholder: 'Search', value: search, 'aria-label': 'Search people' }); find.oninput = () => { search = find.value; draw(); };
  const fields = { name: ['Name', { required: true, maxLength: 80 }], phone: ['Phone', { type: 'tel', maxLength: 20 }], email: ['Email', { type: 'email', maxLength: 120 }], topic: ['Type of matter', { maxLength: 80 }], firm: ['Law firm', { maxLength: 80 }], area: ['Court or area', { maxLength: 60 }], other: ["Other party's name, for a conflict check", { maxLength: 80 }], slot: ['Consultation time', { type: 'datetime-local' }], how: ['Meet by', { maxLength: 40 }], follow: ['Follow up on', { type: 'date' }], note: ['Note', { maxLength: 300 }] };
  const form = make('form', { className: 'pane' }, make('h2', { textContent: 'Add a person' }), make('p', { className: 'hint', textContent: `${s.local ? '' : 'Website bookings and emails arrive by themselves. '}Paste a ${s.local ? 'website booking or ' : ''}WhatsApp message here and the details fill themselves in.` }));
  const paste = make('textarea', { 'aria-label': 'WhatsApp message', placeholder: 'Paste the WhatsApp message' });
  const safe = make('select', { name: 'safe' }, ...['WhatsApp or phone', 'WhatsApp only', 'Phone call only', 'I will contact you'].map((o) => make('option', { textContent: o })));
  let found = {};
  paste.oninput = () => { found = readEnquiry(paste.value); for (const [k, v] of Object.entries(found)) if (v && form.elements[k]) form.elements[k].value = k === 'slot' ? v.replace(' ', 'T') : v; };
  form.append(paste, make('p'), make('div', { className: 'fields' }, ...Object.entries(fields).map(([name, [label, props]]) => field(label, { name, ...props })), make('label', {}, 'Safest way to reach them', safe)), make('div', { className: 'acts' }, make('button', { className: 'main', textContent: 'Add person' })));
  form.onsubmit = (e) => { e.preventDefault(); act(form.querySelector('button.main'), () => change('POST', 'enquiries', { ...Object.fromEntries(new FormData(form)), ref: found.ref, time: found.time ?? '', want: found.want ?? '', progress: found.progress ?? '' }, 'Added.')); };
  const file = make('input', { type: 'file', accept: 'application/json', hidden: true });
  file.onchange = async () => {
    let n = 0, last = '';
    try {
      const people = JSON.parse(await file.files[0].text());
      for (const p of people) try { await api('POST', 'enquiries', p); n += 1; } catch (e) { last = ` ${e.message}.`; }
      await load(); say(`${n} of ${people.length} people brought in.${last}`);
    } catch { say('That file is not an enquiry desk backup.'); }
  };
  draw();
  return [head('Enquiry desk', 'Everyone who wrote, booked or called, and where each person stands.', find, button('Export for the register', () => save(`bbm-enquiries-${s.today}.csv`, new Blob([toCsv(s.enquiries)], { type: 'text/csv' }))), button('Bring in a backup', () => file.click()), file), make('details', {}, make('summary', { textContent: 'Add a person or paste a WhatsApp message' }), form), board];
}

// ---- Email ----
function pasteEmail() {
  const form = make('form', { className: 'pane mail' }, make('h2', { textContent: 'Paste an email' }), make('div', { className: 'fields' }, make('label', {}, 'Sent to', make('select', { name: 'to' }, ...Object.values(MAILBOXES).map(([a]) => make('option', { textContent: a })))), field('From (email address)', { name: 'email', type: 'email', required: true, maxLength: 120 }), field('Name', { name: 'name', maxLength: 80 }), field('Subject', { name: 'subject', maxLength: 200 })), make('p'), field('Email text', { name: 'text', required: true }, 'textarea'), make('div', { className: 'acts' }, make('button', { className: 'main', textContent: 'Prepare the reply' })));
  form.onsubmit = (e) => { e.preventDefault(); act(form.querySelector('button'), () => change('POST', 'messages', Object.fromEntries(new FormData(form)), 'The reply is ready below.')); };
  return form;
}

function email() {
  const open = waiting().sort((a, b) => b.urgent - a.urgent);
  return [s.local ? head('Email', `Paste an email sent to ${Object.values(MAILBOXES).map(([a]) => a).join(', ')}. The agent works out what it wants, adds bookings to the desk and prepares the reply.`) : head('Email', `The agent reads ${s.mailbox.user} every five minutes. It answers bookings, open times and blank forms. Everything else waits for you here.`, button('Check now', async () => { const { result } = await (await api('POST', 'mail', {})).json(); await load(); say(result === '0 new' ? 'No new email.' : `Mailbox: ${result}.`); })),
    s.local ? pasteEmail() : null,
    open.length ? null : make('p', { className: 'ok', textContent: 'No emails are waiting for you.' }),
    ...open.map((m) => {
      const text = make('textarea', { value: m.draft, 'aria-label': `Reply to ${m.name || m.address}`, placeholder: 'Write a reply' });
      return make('article', { className: 'pane mail' }, make('header', {}, make('h3', { textContent: m.subject || 'No subject' }), m.urgent ? make('b', { className: 'warn', textContent: 'Urgent' }) : null, make('small', { textContent: `${m.name ? `${m.name}, ` : ''}${m.address}, ${m.at}${m.to ? `, to ${m.to}` : ''}` })),
        m.intent === 'suspect' ? make('p', { className: 'warn', textContent: 'The sender could not be verified. This may be a fake address.' }) : null,
        make('div', { className: 'letter', textContent: m.body || '(empty)', tabIndex: 0 }), m.draft ? make('p', { className: m.docs?.length ? 'warn' : 'hint', textContent: s.local ? `The agent thinks: ${m.intent}. ${m.docs?.length ? 'Download the form below and attach it. ' : ''}Check the reply, then send it from ${m.to ?? s.mailbox.user}.` : 'The reply below is a draft written by AI. Check every word before you send it.' }) : null, text,
        s.local ? make('div', { className: 'acts' }, button('Open in email app', () => mailTo(m.address, /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject || 'your email'}`, text.value), true), m.docs.map((id) => button(`Download ${s.documents.find((d) => d.id === id).title.toLowerCase()}`, () => download({ id, fields: {} }))),
          button(m.book ? 'Sent: book the time' : 'Mark as sent', () => change('POST', `messages/${m.id}/send`, { text: text.value }, m.book ? 'Booked.' : 'Marked as sent.')), button('No reply needed', () => change('POST', `messages/${m.id}/close`, {}, 'Closed.')))
          : make('div', { className: 'acts' }, button('Send reply', () => { if (confirm(`Send this reply to ${m.address}?`)) return change('POST', `messages/${m.id}/send`, { text: text.value }, 'Reply sent.'); }, true), button('No reply needed', () => change('POST', `messages/${m.id}/close`, {}, 'Closed.'))));
    }),
    s.local ? pane('', make('h2', { textContent: 'Automatic email replies' }), make('p', { className: 'hint', textContent: 'Your mail host sends these by itself, day and night. In its control panel open Autoresponders, add one for each address and paste the text. If it asks for an interval, choose 24 hours, so one person gets one reply a day.' }), make('details', {}, make('summary', { textContent: 'Show and change the wording' }), list(Object.entries(MAILBOXES).map(([key, [address, use, text]]) => {
      const box = make('textarea', { value: s.texts[key] || text, 'aria-label': `Automatic reply for ${address}` });
      return make('div', {}, make('b', { textContent: address }), make('small', { textContent: use }), box, make('div', { className: 'acts' }, button('Copy', async () => { await navigator.clipboard.writeText(box.value); say(`Copied. Paste it into the autoresponder for ${address}.`); }), button('Save wording', () => change('POST', 'texts', { key, text: box.value }, 'Saved.'))));
    }), ''))) : null,
    pane('', make('h2', { textContent: 'Handled' }), list(s.messages.filter((m) => m.status !== 'waiting' && m.intent !== 'told the firm').slice(0, 60).map((m) => make('details', {}, make('summary', { textContent: `${m.direction === 'in' ? 'From' : 'To'} ${m.name || m.address}: ${m.subject}` }), make('small', { textContent: `${m.at}, ${m.intent || m.status}${m.status === 'automatic' ? ', sent by the agent' : ''}` }), make('div', { className: 'letter', textContent: m.body }))), 'Nothing yet.'))];
}

// ---- Documents ----
async function download(data) { const res = await api('POST', 'documents', data); save(res.headers.get('content-disposition').match(/"(.+)"/)[1], await res.blob()); say('Document made.'); }
let chosen = 'letter';
function documents() {
  const doc = s.documents.find((d) => d.id === chosen);
  const form = make('form', { className: 'pane a' }, make('h2', { textContent: doc.title }), make('p', { className: 'hint', textContent: s.local ? 'You get a Word file you can still edit.' : doc.auto ? 'Anyone who emails the firm asking for this gets it automatically.' : 'Made only here, by you. You get a Word file you can still edit.' }));
  const inputs = doc.fields.map((f) => [f, make(/^(Message|Work to be done|Fees)$/.test(f) ? 'textarea' : 'input', { maxLength: 8000 })]);
  const to = make('input', { type: 'email', placeholder: 'name@example.com', maxLength: 120 });
  const data = () => ({ id: doc.id, fields: Object.fromEntries(inputs.map(([f, i]) => [f, i.value])) });
  form.append(...inputs.map(([f, i]) => make('p', {}, make('label', {}, f, i))), make('p', {}, make('label', {}, 'Email it to (optional)', to)),
    make('div', { className: 'acts' }, button('Download Word file', () => download(data()), true),
      button('Send by email', async () => { if (!to.value) throw new Error('Type the email address first.'); if (/draft/.test(doc.title) && !confirm('This is a draft. Has an attorney checked it?')) return; if (s.local) { if (!demo) await download(data()); await mailTo(to.value, `${doc.title.replace(' (draft)', '')} from BBM Legal`, `Good day,\n\nPlease find attached: ${doc.title.replace(' (draft)', '')}.\n\nBBM Legal\n083 762 7112`); if (!demo) say('Attach the downloaded file to the email that opened, then press send there.'); return; } if (confirm(`Send "${doc.title}" to ${to.value}?`)) return change('POST', 'documents', { ...data(), to: to.value }, 'Document sent.'); })));
  form.onsubmit = (e) => e.preventDefault();
  return [head('Documents', 'Make a document in seconds, then download it or email it to anyone.'), make('div', { className: 'grid' },
    pane('b', make('h2', { textContent: 'Choose one' }), make('div', { className: 'pick' }, ...s.documents.map((d) => { const b = make('button', { type: 'button', 'aria-pressed': String(d.id === chosen) }, d.title, make('small', { textContent: s.local ? (d.auto ? 'Ready to send' : 'You fill it in') : d.auto ? 'On request by email' : 'Made by you' })); b.onclick = () => { chosen = d.id; show(); }; return b; }))), form)];
}

// ---- Reports ----
function reports() {
  const now = make('div', { className: 'letter', hidden: true });
  return [head('Daily report', s.local ? `Written Monday to Friday from ${s.settings.report_time}, while the platform is open. Email it to ${s.settings.report_to} with one button.` : `Written Monday to Friday at ${s.settings.report_time} and emailed to ${s.settings.report_to}.`, button('Show today so far', async () => { now.textContent = (await (await api('POST', 'report', {})).json()).body; now.hidden = false; }, true)), now,
    pane('', make('h2', { textContent: 'Past reports' }), list(s.reports.map((r, i) => make('details', { open: i === 0 }, make('summary', { textContent: `${slotText(`${r.day} 00:00`).replace(' at 00:00', '')}${r.emailed ? '' : ' (not emailed yet)'}` }), make('div', { className: 'letter', textContent: r.body }), s.local ? button('Email this report', () => mailTo(s.settings.report_to, `BBM Legal daily report, ${r.day}`, r.body)) : null)), 'The first report appears here on the next working day.'))];
}

// ---- Settings ----
function safety() {
  const file = make('input', { type: 'file', accept: 'application/json', hidden: true });
  file.onchange = async () => { try { const text = await file.files[0].text(); if (confirm('Replace everything here with this backup? You will need the password it was made with.')) restore(text); } catch (e) { say(e.message); } file.value = ''; };
  const now = make('input', { type: 'password', autocomplete: 'current-password', required: true }), next = make('input', { type: 'password', autocomplete: 'new-password', required: true });
  const form = make('form', {}, make('p', {}, make('label', {}, 'Current password', now)), make('p', {}, make('label', {}, 'New password, 12 characters or more, or the members\' password', next)), make('button', { textContent: 'Change password' }));
  form.onsubmit = (e) => { e.preventDefault(); act(form.lastChild, async () => { await changePassword(now.value, next.value); form.reset(); say('Password changed. Older backups still open with the old one.'); }); };
  return pane('', make('h2', { textContent: 'Backup and password' }), make('p', { className: 'hint', textContent: 'Everything is saved only in this browser. A backup is locked with your password. Use it to move to another device, or if this browser is cleared.' }), make('div', { className: 'acts' }, button('Back up now', () => { const copy = backup(); save(`bbm-platform-backup-${s.today}.json`, copy); say('Backup made. Keep it somewhere safe.'); }, true), button('Restore a backup', () => file.click()), file), form);
}

function settings() {
  const put = (key) => (value) => change('POST', 'settings', { key, value }, 'Saved.');
  const sw = (key, label, text) => { const i = make('input', { type: 'checkbox', checked: s.settings[key] === 'Yes' }); i.onchange = () => act(i, () => put(key)(i.checked ? 'Yes' : 'No')); i.setAttribute('role', 'switch'); return make('label', { className: 'switch' }, make('span', { textContent: label }, make('small', { textContent: text })), i); };
  const text = (key, label, props, tag) => { const i = make(tag ?? 'input', { value: s.settings[key], ...props }); const f = make('form', { className: 'inline' }, make('label', {}, label, i), make('button', { textContent: 'Save' })); f.onsubmit = (e) => { e.preventDefault(); act(f.lastChild, () => put(key)(i.value)); }; return f; };
  return [head('Settings', s.local ? 'Times, reports, backups and your password.' : 'What the agents may do on their own.', button('Sign out', signOut)), make('div', { className: 'grid' },
    s.local ? safety() : pane('', make('h2', { textContent: 'The agents may' }), sw('auto_confirm', 'Confirm bookings', 'Only open times, and never when there is a possible conflict.'), sw('auto_reply', 'Reply to emails', 'Open times, confirmations and a receipt. Never legal advice or fees.'), sw('auto_documents', 'Send blank forms on request', 'The checklist, forms and divorce guide. Never drafts or client files.'), sw('auto_reminders', 'Remind clients the day before', 'By email. Without an email address you get a task instead.')),
    pane('', make('h2', { textContent: 'Times and reports' }), text('times', 'Consultation times'), text('closed', 'Extra days closed (weekends and public holidays already are)', {}, 'textarea'), text('report_time', 'Daily report at', { type: 'time' }), text('report_to', 'Send the report to', { type: 'email' })))];
}

// ---- WhatsApp ----
/** Opens WhatsApp with the text ready. The tab must open on the click itself, or the browser blocks it. */
async function toWhatsApp(phone, text, saveFirst) {
  if (demo) { await saveFirst?.(); say(`Demonstration: nothing is sent. WhatsApp would open with: ${text}`); return; }
  const tab = open('', '_blank'); if (tab) tab.opener = null;
  try { await saveFirst?.(); } catch (err) { tab?.close(); throw err; }
  const url = `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;
  if (tab) tab.location.href = url; else location.href = url;
}
const copy = (get) => button('Copy', async () => { await navigator.clipboard.writeText(get()); say('Copied. Paste it into the WhatsApp Business app.'); });
const chatsWaiting = () => s.chats.filter((c) => c.direction === 'in' && c.status === 'waiting');
const followUps = () => s.enquiries.filter((e) => isDue(e) && canUse(e.safe).whatsapp && waNumber(e.phone) && (e.step ?? 0) < FOLLOW.length && !chatsWaiting().some((c) => c.person === e.id));
const unallocated = () => s.enquiries.filter((e) => /attorney|both/i.test(e.want ?? '') && !e.attorney && e.status !== 'Closed');

function whatsapp() {
  const person = (id) => s.enquiries.find((e) => e.id === id), history = (id, now) => s.chats.filter((c) => c.person === id && c !== now);
  const area = (value, label) => make('textarea', { value, 'aria-label': label, placeholder: 'Write a reply' });
  const paste = make('form', { className: 'pane a', id: 'paste' }, make('h2', { textContent: 'Paste a message' }), make('p', { className: 'hint', textContent: 'The agent reads it, adds the person to the desk and prepares the reply. A message from the website already holds the number.' }),
    make('div', { className: 'fields' }, field('WhatsApp number', { name: 'phone', type: 'tel', maxLength: 20 }), field('Name', { name: 'name', maxLength: 80 })), make('p'), field('Message', { name: 'text', required: true, maxLength: 4000 }, 'textarea'), make('div', { className: 'acts' }, make('button', { className: 'main', textContent: 'Prepare the reply' })));
  paste.onsubmit = (e) => { e.preventDefault(); act(paste.querySelector('button'), () => change('POST', 'chats', Object.fromEntries(new FormData(paste)), 'The reply is ready.')); };

  const waitingNow = chatsWaiting().sort((a, b) => b.urgent - a.urgent).map((c) => {
    const e = person(c.person), text = area(c.draft, `Reply to ${e.name}`), past = history(e.id, c), can = canUse(e.safe).whatsapp;
    return make('article', { className: 'pane mail' }, make('header', {}, make('h3', { textContent: e.name }), c.urgent ? make('b', { className: 'warn', textContent: 'Urgent' }) : null, make('small', { textContent: `${c.want}, ${c.at}` })),
      make('div', { className: 'letter', textContent: c.text, tabIndex: 0 }), can ? null : make('p', { className: 'warn', textContent: 'This person asked not to be sent a WhatsApp.' }),
      make('p', { className: 'hint', textContent: c.draft ? 'Check the reply, then press send in WhatsApp.' : 'The agent has no fixed answer for this one. Please write the reply.' }), text,
      make('div', { className: 'acts' }, can ? button('Send in WhatsApp', () => { if (!text.value.trim()) throw new Error('Write the reply first.'); return toWhatsApp(e.phone, text.value, () => change('POST', `chats/${c.id}/send`, { text: text.value })); }, true) : null, button('No reply needed', () => change('POST', `chats/${c.id}/close`, {}, 'Closed.'))),
      past.length ? make('details', {}, make('summary', { textContent: `Earlier messages (${past.length})` }), ...past.map((m) => make('div', { className: 'letter', textContent: `${m.direction === 'in' ? e.name : 'BBM Legal'}, ${m.at}\n${m.text}` }))) : null);
  });

  const follow = followUps().map((e) => { const step = e.step ?? 0, text = area(`Good day ${first(e.name)}, this is BBM Legal. ${FOLLOW[step][1]}`, `Follow-up to ${e.name}`);
    return make('div', {}, make('b', { textContent: e.name }), make('small', { textContent: `Follow-up ${step + 1} of ${FOLLOW.length}, due ${e.follow}` }), text, make('div', { className: 'acts' }, button('Send follow-up', () => toWhatsApp(e.phone, text.value, () => change('POST', `follow/${e.id}`, { text: text.value })), true), button('Stop', () => change('PATCH', `enquiries/${e.id}`, { follow: '' }, 'No more follow-ups for this person.')))); });

  const wanting = unallocated().map((e) => {
    const best = e.other ? suggest(e, s.attorneys, s.enquiries) : [], pick = make('select', { 'aria-label': `Attorney for ${e.name}` }, ...best.map(({ attorney: a, why, load: n }) => make('option', { value: a.id, textContent: `${a.name} (${why.length ? `fits ${why.join(' and ')}` : 'available'}, ${n} open)` })));
    const other = make('input', { value: e.other, maxLength: 80, 'aria-label': `Other party for ${e.name}` });
    const chosenOne = () => s.attorneys.find((a) => a.id === pick.value);
    return make('div', {}, make('b', { textContent: e.name }), make('small', { textContent: [e.topic, e.area, e.progress].filter(Boolean).join(', ') }),
      e.other ? null : make('div', { className: 'inline' }, make('label', {}, 'Other party, to check for conflicts', other), button('Save', () => change('PATCH', `enquiries/${e.id}`, { other: other.value }))),
      e.other && !best.length ? make('p', { className: 'hint', textContent: 'No attorney on the list is free of conflicts and available.' }) : null,
      best.length ? make('div', { className: 'acts' }, pick, button('Allocate', () => change('POST', `allocate/${e.id}`, { attorney: pick.value }, 'Allocated.'), true),
        button('Ask if available', () => { const a = chosenOne(); if (!waNumber(a.phone)) throw new Error('Add their WhatsApp number first.'); return toWhatsApp(a.phone, `Good day ${first(a.name)}, this is BBM Legal. We have a matter that may suit you: ${[e.topic, e.area, e.progress].filter(Boolean).join(', ')}. Please check these names for conflicts and tell us whether you are available: ${e.name} and ${e.other}.`); })) : null);
  });

  const form = make('form', {}, make('div', { className: 'fields' }, field('Name', { name: 'name', required: true, maxLength: 80 }), field('Law firm', { name: 'firm', maxLength: 80 }), field('WhatsApp number', { name: 'phone', type: 'tel', maxLength: 20 }), field('Types of matter, with commas', { name: 'matters', maxLength: 200 }), field('Courts or areas, with commas', { name: 'areas', maxLength: 200 }), field('Languages', { name: 'languages', maxLength: 120 }), field('Names they cannot act for or against', { name: 'conflicts', maxLength: 600 })), make('div', { className: 'acts' }, make('button', { className: 'main', textContent: 'Add attorney' })));
  form.onsubmit = (e) => { e.preventDefault(); act(form.querySelector('button'), () => change('POST', 'attorneys', Object.fromEntries(new FormData(form)), 'Attorney added.')); };
  const team = s.attorneys.map((a) => make('div', {}, make('b', { textContent: a.name }), make('small', { textContent: [a.firm, a.matters, a.areas, a.languages, `${s.enquiries.filter((e) => e.attorney === a.id && e.status !== 'Closed').length} open`].filter(Boolean).join(' · ') }),
    make('div', { className: 'acts' }, button(a.available === 'Yes' ? 'Available' : 'Not available', () => change('PATCH', `attorneys/${a.id}`, { available: a.available === 'Yes' ? 'No' : 'Yes' }, `${a.name} is now ${a.available === 'Yes' ? 'not available' : 'available'}.`)), button('Remove', () => { if (confirm(`Remove ${a.name} from the list?`)) return change('DELETE', `attorneys/${a.id}`, {}, 'Removed.'); }))));

  const texts = [...Object.entries(AUTOMATIC).map(([k, [name, text]]) => [k, name, text]), ...Object.entries(QUICK).map(([k, [name, , text]]) => [k, `${name}, shortcut /${k}`, text])].map(([key, name, text]) => {
    const box = area(s.texts[key] || text, name);
    return make('div', {}, make('b', { textContent: name }), box, make('div', { className: 'acts' }, copy(() => fill(box.value, s.open)), button('Save wording', () => change('POST', 'texts', { key, text: box.value }, 'Saved.'))));
  });
  const stat = (n, text) => make('div', { className: 'pane tile' }, make('b', { textContent: n }), make('span', { textContent: text }));
  return [head('WhatsApp', 'Messages to 083 762 7112: replies, follow-ups and attorneys, in one place.', button('Open WhatsApp Web', () => { if (demo) say('Demonstration: WhatsApp Web would open.'); else open('https://web.whatsapp.com', '_blank', 'noopener'); })),
    make('div', { className: 'stats' }, stat(waitingNow.length, 'waiting for a reply'), stat(follow.length, 'follow-ups due'), stat(wanting.length, 'need an attorney'), stat(s.chats.filter((c) => c.direction === 'out' && c.at.startsWith(s.today)).length, 'sent today')),
    ...waitingNow,
    make('div', { className: 'grid' }, paste, pane('b', make('h2', { textContent: 'Follow-ups due' }), list(follow, 'Nobody is due today.')),
      pane('full', make('h2', { textContent: 'Allocate an attorney' }), list(wanting, 'No matter is waiting for an attorney.')),
      pane('full', make('h2', { textContent: 'Attorneys' }), list(team, 'No attorneys yet.'), make('details', {}, make('summary', { textContent: 'Add an attorney' }), form)),
      pane('full', make('h2', { textContent: 'Automatic replies' }), make('p', { className: 'hint', textContent: 'WhatsApp sends the first two by itself once they are in the free WhatsApp Business app. There, open Business tools, then Greeting message, Away message or Quick replies, and paste the text. A quick reply appears when you type its shortcut. The website assistant already answers by itself.' }), make('details', {}, make('summary', { textContent: 'Show and change the wording' }), list(texts, '')))),
  ];
}

const TABS = { today: ['Today', today], desk: ['Enquiries', desk, () => s.enquiries.filter((e) => e.status === 'New').length], whatsapp: ['WhatsApp', whatsapp, () => chatsWaiting().length], email: ['Email', email, () => waiting().length], documents: ['Documents', documents], reports: ['Reports', reports], settings: ['Settings', settings] };
const current = () => (location.hash === '#whatsapp' && s && !s.local ? 'today' : pageName());
const pageName = () => (TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'today');

function show() {
  if (!s) return;
  const tab = current();
  $('tabs').replaceChildren(...Object.entries(TABS).filter(([id]) => s.local || id !== 'whatsapp').map(([id, [name, , count]]) => { const a = make('a', { href: `#${id}` }, name, count?.() ? make('i', { textContent: count() }) : null); if (id === tab) a.setAttribute('aria-current', 'page'); return a; }));
  view.replaceChildren(...TABS[tab][1]().filter(Boolean));
  document.title = `${TABS[tab][0]} | BBM Agents`;
}
async function load() { s = await (await api('GET', 'state')).json(); show(); }

addEventListener('hashchange', () => { show(); scrollTo(0, 0); view.focus({ preventScroll: true }); $('tabs').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); });
// New work appears by itself, but never while someone is busy typing or reading an open item.
let typed = false;
view.addEventListener('input', () => { typed = true; });
setInterval(() => { if (!document.hidden && !typed && ['today', 'desk'].includes(current()) && !view.querySelector('details[open]') && !view.contains(document.activeElement)) load().catch(() => {}); }, 60000);
addEventListener('hashchange', () => { typed = false; });
ready.then(load).catch((e) => say(e.message));
