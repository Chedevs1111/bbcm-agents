import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, openSlots } from '../docs/platform/agent.mjs';
import { blank, handle, tick } from '../docs/platform/desk.mjs';
import { isSealed, makeKey, seal, unseal } from '../docs/platform/vault.mjs';

const at = (iso) => Date.parse(`${iso}:00+02:00`);
const NOW = at('2027-01-04T10:00');
const run = (st, method, path, body) => handle(st, method, path, body, NOW);
const email = (st, text, more = {}) => { run(st, 'POST', 'messages', { email: 'neo@example.com', name: 'Neo Example', subject: 'Hello', text, ...more }); return st.messages[0]; };
const slot = openSlots(blank().settings, [], clock(NOW).day)[0];

test('the saved copy hides the data, opens with the password only, and notices changes', async () => {
  const lock = await makeKey('a long test password');
  const text = await seal({ name: 'Thandi Example' }, lock);
  assert.ok(isSealed(text) && !text.includes('Thandi') && !text.includes('password'));
  assert.equal((await unseal(text, 'a long test password')).data.name, 'Thandi Example');
  await assert.rejects(unseal(text, 'a long test passwore'));
  const box = JSON.parse(text); box.data = (box.data[0] === 'A' ? 'B' : 'A') + box.data.slice(1);
  await assert.rejects(unseal(JSON.stringify(box), 'a long test password'));
  assert.notEqual(JSON.parse(await seal({}, lock)).iv, JSON.parse(await seal({}, lock)).iv);
  for (const bad of ['', '[]', '{"bbm":1}', 'null']) assert.equal(isSealed(bad), false);
});

test('one time cannot be booked twice, and a refused person is not added', () => {
  const st = blank();
  run(st, 'POST', 'enquiries', { name: 'One', slot, status: 'Consultation booked' });
  assert.throws(() => run(st, 'POST', 'enquiries', { name: 'Two', slot, status: 'Consultation booked' }), /already booked/);
  assert.equal(st.enquiries.length, 1);
});

test('a pasted website booking reaches the desk and is booked only once the reply was sent', () => {
  const st = blank();
  const m = email(st, `Website booking BBM-270104-ABCD\nName: Neo Example\nPhone: 0820001111\nConsultation: ${slot}\nMeet by: Phone call`);
  assert.equal(st.enquiries[0].status, 'New');
  assert.match(m.draft, /is confirmed for/);
  assert.doesNotMatch(m.draft, /automatic reply/);
  run(st, 'POST', `messages/${m.id}/send`, { text: m.draft });
  assert.equal(st.enquiries[0].status, 'Consultation booked');
  assert.throws(() => run(st, 'POST', `messages/${m.id}/send`, { text: 'again' }), /already dealt/);
});

test('three open times are offered, and the answer is understood', () => {
  const st = blank();
  const m = email(st, 'Can I book a consultation?');
  assert.equal(m.offer.length, 3);
  run(st, 'POST', `messages/${m.id}/send`, { text: m.draft });
  email(st, '2');
  assert.equal(st.enquiries[0].slot, m.offer[1]);
});

test('a possible conflict is never confirmed', () => {
  const st = blank();
  run(st, 'POST', 'enquiries', { name: 'Jane', other: 'Neo Example' });
  const m = email(st, `Website booking BBM-270104-ABCE\nName: Neo Example\nPhone: 0820001111\nConsultation: ${slot}`);
  assert.equal(m.book, '');
  assert.doesNotMatch(m.draft, /is confirmed|conflict/);
  assert.match(st.tasks[0].title, /conflict/);
});

test('danger is flagged and the reply keeps the emergency numbers', () => {
  const st = blank();
  const m = email(st, 'He threatened me and I am scared');
  assert.equal(m.urgent, true); assert.match(m.draft, /10111/); assert.match(st.tasks[0].title, /URGENT/);
});

test('the report is written once from 17:00, Monday to Friday, with a reminder the day before', () => {
  const st = blank();
  run(st, 'POST', 'enquiries', { name: 'Neo Example', slot: '2027-01-12 09:00', status: 'Consultation booked' });
  for (const [when, n] of [['2027-01-09T18:00', 0], ['2027-01-10T18:00', 0], ['2027-01-11T16:59', 0], ['2027-01-11T17:00', 1], ['2027-01-11T18:00', 1], ['2027-01-12T17:00', 2]]) { tick(st, at(when)); assert.equal(st.reports.length, n, when); }
  assert.equal(st.tasks.filter((t) => /^Remind Neo/.test(t.title)).length, 1);
  assert.match(st.reports[1].body, /Next consultations\n.*Neo Example/);
});

test('deleting a person removes their emails, tasks and log lines', () => {
  const st = blank();
  email(st, `Website booking BBM-270104-ABCF\nName: Neo Example\nPhone: 0820001111\nConsultation: ${slot}`);
  run(st, 'DELETE', `enquiries/${st.enquiries[0].id}`);
  assert.ok(!JSON.stringify(st).includes('Neo Example') && !JSON.stringify(st).includes('neo@example.com'));
});
