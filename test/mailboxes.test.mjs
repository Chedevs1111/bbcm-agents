import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ignoreReason, understand } from '../docs/platform/agent.mjs';
import { blank, handle } from '../docs/platform/desk.mjs';
import { MAILBOXES, boxOf } from '../docs/platform/mailboxes.mjs';

const NOW = Date.parse('2027-01-04T10:00:00+02:00');
const paste = (st, to, text) => { handle(st, 'POST', 'messages', { to, email: 'neo@example.com', name: 'Neo Example', subject: 'Hello', text }, NOW); return st.messages[0]; };

test('each email is matched to the mailbox it was sent to', () => {
  assert.equal(boxOf('BBM Legal <Claims@bbm.africa>'), 'claims');
  assert.equal(boxOf('bookings@bbm.africa'), 'bookings');
  for (const other of ['', undefined, 'someone@example.com']) assert.equal(boxOf(other), 'enquiries');
});

test('a claim gets the claim reply, but a booking or a danger word still comes first', () => {
  const st = blank(), m = paste(st, 'claims@bbm.africa', 'Please see my papers.');
  assert.deepEqual([m.intent, m.to], ['claim', 'claims@bbm.africa']);
  assert.match(m.draft, /claim or case number/);
  assert.equal(paste(st, 'claims@bbm.africa', 'Can I book a consultation?').intent, 'wants a consultation');
  assert.ok(paste(st, 'claims@bbm.africa', 'I am scared, he is violent').urgent);
  assert.equal(paste(st, 'enquiries@bbm.africa', 'Please see my papers.').intent, 'other');
});

test('our own mailboxes never answer each other', () => {
  for (const [address] of Object.values(MAILBOXES)) assert.equal(ignoreReason({ email: address, headers: {} }, 'enquiries@bbm.africa'), 'from the firm itself');
  assert.equal(understand({ subject: '', text: 'Hi', headers: {} }).intent, 'other');
});

test('automatic replies say what they are, never confirm a booking, and can be reworded', () => {
  for (const [, , text] of Object.values(MAILBOXES)) assert.match(text, /automatic reply, not legal advice/);
  assert.match(MAILBOXES.bookings[2], /not booked until we confirm/);
  const st = blank(); handle(st, 'POST', 'texts', { key: 'claims', text: 'New wording' }, NOW);
  assert.equal(st.texts.claims, 'New wording');
});

test('a desk saved with the old report address moves to the new one, and a chosen address is kept', () => {
  const st = blank(); st.settings.report_to = 'info@bbcmsummons.co.za';
  assert.equal(handle(st, 'GET', 'state', {}, NOW).settings.report_to, 'enquiries@bbm.africa');
  st.settings.report_to = 'me@example.com';
  assert.equal(handle(st, 'GET', 'state', {}, NOW).settings.report_to, 'me@example.com');
});
