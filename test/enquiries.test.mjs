import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { canUse, conflicts, readEnquiry, toCsv, waNumber } from '../docs/enquiries.mjs';

const MESSAGE = `Website enquiry BBM-261219-4K7Q
Name: Thandi Example
Phone: 082 000 0000
Help needed: Divorce
Best time to call: Morning
Safest way to reach me: WhatsApp only

Please contact me to arrange a first conversation.`;

test('reads every line the website sends', () => {
  assert.deepEqual(readEnquiry(MESSAGE), {
    name: 'Thandi Example', phone: '082 000 0000', topic: 'Divorce', time: 'Morning', safe: 'WhatsApp only', ref: 'BBM-261219-4K7Q',
  });
  assert.equal(readEnquiry('Hi, I need help').name, '');
});

test('turns South African numbers into WhatsApp form and refuses unusable ones', () => {
  for (const n of ['082 000 0000', '+27 82 000 0000', '0027820000000']) assert.equal(waNumber(n), '27820000000');
  for (const n of ['', '12345', 'call me']) assert.equal(waNumber(n), '');
});

test('flags a conflict from either side, ignoring case, and never against itself or a blank', () => {
  const a = { id: 1, name: 'Thandi Example', other: 'Sipho Example' };
  const b = { id: 2, name: 'sipho  example', other: '' };
  const c = { id: 3, name: 'Someone Else', other: '' };
  assert.deepEqual(conflicts(b, [a, b, c]), [a]);
  assert.deepEqual(conflicts(a, [a, b, c]), [b]);
  assert.deepEqual(conflicts(c, [a, b, c]), []);
});

test('only offers the ways to reach someone that they said are safe', () => {
  assert.deepEqual(canUse('WhatsApp only'), { whatsapp: true, call: false });
  assert.deepEqual(canUse('Phone call only'), { whatsapp: false, call: true });
  assert.deepEqual(canUse('I will contact you'), { whatsapp: false, call: false });
  assert.deepEqual(canUse(''), { whatsapp: true, call: true });
});

test('exports the register columns, and no cell can run as a formula', () => {
  const csv = toCsv([{ id: 1, name: '=HYPERLINK("x")', phone: '0820000000', topic: 'Divorce', status: 'New', received: '2026-12-19' }]);
  assert.equal(csv.split('\n')[0], readFileSync(new URL('../register/Enquiries.csv', import.meta.url), 'utf8').trim());
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
});
