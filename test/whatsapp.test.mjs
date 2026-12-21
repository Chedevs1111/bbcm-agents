import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blank, handle } from '../docs/platform/desk.mjs';
import { AUTOMATIC, QUICK, fill, readWhatsApp, suggest } from '../docs/platform/whatsapp.mjs';

const NOW = Date.parse('2027-01-04T10:00:00+02:00'), DAY = 864e5;
const run = (st, method, path, body, ms = NOW) => handle(st, method, path, body, ms);
const chat = (st, text, phone = '082 000 0001', name = 'Neo Example') => { run(st, 'POST', 'chats', { text, phone, name }); return st.chats[0]; };

test('recognises what a message wants, and leaves the rest to a person', () => {
  const want = (t) => readWhatsApp(t, []).want;
  assert.equal(want('How much does it cost?'), QUICK.fees[0]);
  assert.equal(want('2'), QUICK.attorney[0]);
  assert.equal(want('I need an attorney for a divorce'), QUICK.attorney[0]);
  assert.equal(want('We want to refer a dispute'), QUICK.refer[0]);
  const other = readWhatsApp('Will I win my case?', []);
  assert.deepEqual([other.want, other.reply], ['A person must answer', '']);
});

test('danger comes before everything else and makes an urgent task', () => {
  const st = blank(), c = chat(st, 'How much is it? My husband hit me');
  assert.ok(c.urgent && c.draft.includes('10111'));
  assert.match(st.tasks[0].title, /^URGENT WhatsApp from Neo/);
});

test('a website message is read into the desk, and the same number never makes a second person', () => {
  const st = blank();
  chat(st, 'Website enquiry BBM-1\nName: Thandi Example\nFirm: Example Inc\nPhone: 082 000 0009\nRequest: Both\nHelp needed: Children\nCourt or area: Pretoria', '', '');
  chat(st, 'Hello again', '+27 82 000 0009', '');
  assert.equal(st.enquiries.length, 1);
  const e = st.enquiries[0];
  assert.deepEqual([e.name, e.firm, e.area, e.want, e.source], ['Thandi Example', 'Example Inc', 'Pretoria', 'Both', 'WhatsApp']);
  assert.equal(st.chats.filter((c) => c.status === 'waiting').length, 1);
  assert.throws(() => chat(st, 'Hi', ''), /number/);
  chat(st, 'Can you allocate an attorney?', '082 000 0010');
  assert.equal(st.enquiries[1].want, 'An attorney allocated');
});

test('sending plans three follow-ups, a new message starts again, and safety wishes are kept', () => {
  const st = blank(), c = chat(st, 'We want to refer a dispute'), e = st.enquiries[0];
  run(st, 'POST', `chats/${c.id}/send`, { text: 'Thank you.' });
  assert.deepEqual([e.status, e.follow], ['Contacted', '2027-01-06']);
  assert.throws(() => run(st, 'POST', `chats/${c.id}/send`, { text: 'Again' }), /already/);
  run(st, 'POST', `follow/${e.id}`, { text: 'One' }, NOW + 2 * DAY); assert.equal(e.follow, '2027-01-09');
  run(st, 'POST', `follow/${e.id}`, { text: 'Two' }, NOW + 5 * DAY); run(st, 'POST', `follow/${e.id}`, { text: 'Three' }, NOW + 10 * DAY);
  assert.equal(e.follow, '');
  assert.throws(() => run(st, 'POST', `follow/${e.id}`, { text: 'Four' }), /All follow-ups/);
  e.safe = 'I will contact you';
  run(st, 'POST', `chats/${chat(st, 'Hello').id}/send`, { text: 'Thank you.' });
  assert.equal(e.follow, '');
});

test('one attorney never acts for both sides, and matters go to who fits best', () => {
  const st = blank();
  const add = (d) => { run(st, 'POST', 'attorneys', d); return st.attorneys.at(-1); };
  const person = (d) => { run(st, 'POST', 'enquiries', d); return st.enquiries.at(-1); };
  const a = add({ name: 'Naledi', matters: 'Children', areas: 'Pretoria' }), b = add({ name: 'Willem', matters: 'Property', areas: 'Durban', conflicts: 'Blocked Person' });
  const one = person({ name: 'Thandi', topic: 'Children', area: 'Pretoria High Court' });
  assert.throws(() => run(st, 'POST', `allocate/${one.id}`, { attorney: a.id }), /other party/);
  run(st, 'PATCH', `enquiries/${one.id}`, { other: 'Sipho' });
  assert.equal(suggest(one, st.attorneys, st.enquiries)[0].attorney.name, 'Naledi');
  run(st, 'POST', `allocate/${one.id}`, { attorney: a.id });
  const two = person({ name: 'Sipho', other: 'Thandi', topic: 'Children' });
  assert.throws(() => run(st, 'POST', `allocate/${two.id}`, { attorney: a.id }), /other side/);
  const three = person({ name: 'Blocked Person', other: 'Someone' });
  assert.throws(() => run(st, 'POST', `allocate/${three.id}`, { attorney: b.id }), /conflict/);
  assert.throws(() => run(st, 'DELETE', `attorneys/${a.id}`), /still has a matter/);
});

test('deleting a person removes their messages, and an older desk opens without the new parts', () => {
  const st = blank(); chat(st, 'Hello'); run(st, 'DELETE', `enquiries/${st.enquiries[0].id}`);
  assert.equal(st.chats.length, 0);
  const old = blank(); delete old.chats; delete old.attorneys; delete old.texts;
  assert.deepEqual(run(old, 'GET', 'state').chats, []);
});

test('changed wording is used, and every automatic text fills in completely', () => {
  const st = blank(); run(st, 'POST', 'texts', { key: 'fees', text: 'Our fee list is on its way.' });
  assert.equal(chat(st, 'What does it cost?').draft, 'Our fee list is on its way.');
  assert.throws(() => run(st, 'POST', 'texts', { key: 'nope', text: 'x' }));
  for (const t of [...Object.values(AUTOMATIC).map((x) => x[1]), ...Object.values(QUICK).map((x) => x[2])]) assert.ok(!/[{}]/.test(fill(t, [])) && !/[{}]/.test(fill(t, ['2027-01-05 09:00'])));
});
