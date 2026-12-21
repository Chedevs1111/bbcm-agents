import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { canUse, conflicts, doubleBooked, readEnquiry, slotText, toCsv, toIcs, waNumber } from '../docs/enquiries.mjs';

const MESSAGE = `Website enquiry BBM-261219-4K7Q
Name: Thandi Example
Phone: 082 000 0000
Help needed: Divorce
Best time to call: Morning
Safest way to reach me: WhatsApp only

Please contact me to arrange a first conversation.`;

test('reads every line the website sends', () => {
  assert.deepEqual(readEnquiry(MESSAGE), {
    name: 'Thandi Example', phone: '082 000 0000', topic: 'Divorce', time: 'Morning', safe: 'WhatsApp only', email: '', slot: '', how: '', ref: 'BBM-261219-4K7Q', firm: '', area: '', want: '', progress: '',
  });
  const referral = readEnquiry('Website enquiry BBM-1\nFirm: Example Inc\nCourt or area: Pretoria\nRequest: Both\nStage: Defended');
  assert.deepEqual([referral.firm, referral.area, referral.want, referral.progress], ['Example Inc', 'Pretoria', 'Both', 'Defended']);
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

test('reads the time and meeting type from a website booking', () => {
  const e = readEnquiry('Website booking BBM-261219-AB12\nName: Thandi Example\nConsultation: 2026-12-22 11:00\nMeet by: Phone call');
  assert.deepEqual([e.ref, e.slot, e.how], ['BBM-261219-AB12', '2026-12-22 11:00', 'Phone call']);
  assert.equal(readEnquiry('Consultation: next week').slot, '');
});

test('only a confirmed consultation blocks a time', () => {
  const booked = { id: 1, slot: '2026-12-22 11:00', status: 'Consultation booked' };
  const asked = { id: 2, slot: '2026-12-22 11:00', status: 'New' };
  assert.deepEqual(doubleBooked(asked, [booked, asked]), [booked]);
  assert.deepEqual(doubleBooked(booked, [booked, asked]), []);
  assert.deepEqual(doubleBooked({ id: 3, slot: '' }, [{ id: 4, slot: '', status: 'Consultation booked' }]), []);
});

test('the calendar entry is South African time, one hour, and cannot be broken by a name', () => {
  const ics = toIcs({ id: 'x', name: 'A, B\r\nEND:VEVENT', slot: '2026-12-22 11:00', phone: '082' });
  assert.match(ics, /DTSTART:20261222T090000Z\r\nDTEND:20261222T100000Z/);
  assert.match(ics, /SUMMARY:Consultation: A\\, B END:VEVENT\r\n/);
  assert.equal(slotText('2026-12-22 11:00').replace(',', ''), 'Tuesday 22 December at 11:00');
});
