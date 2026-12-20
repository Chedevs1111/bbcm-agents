import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BIG, lockPages } from '../docs/members.mjs';
import { sample } from '../docs/platform/demo.mjs';
import { handle } from '../docs/platform/desk.mjs';
import { isSealed, unseal } from '../docs/platform/vault.mjs';

const read = (p) => readFileSync(new URL(`../docs/${p}`, import.meta.url), 'utf8');

test('the members pages are published locked, and the open pages only ask for the password', async () => {
  const locked = ['members.json', ...BIG.map((p) => `locked/${p}.json`)], open = ['members', 'agents', 'savings', 'index', ...BIG].map((p) => `${p}.html`);
  for (const f of locked) assert.ok(isSealed(read(f)), f);
  assert.equal(new Set(locked.map((f) => JSON.parse(read(f)).salt)).size, 1, 'one sign-in opens every page');
  for (const f of [...locked, ...open]) assert.doesNotMatch(read(f), /Meet the agents|Morning brief|Value to the firm|R20 000|Mokoena|firm>|BBM Agents desk/, f);
  const files = await lockPages({ agents: '<h1>Secret é</h1>', campus: 'big' }, 'only for this test'), text = files.members;
  assert.deepEqual((await unseal(text, 'only for this test')).data, { agents: '<h1>Secret é</h1>' });
  assert.equal((await unseal(files['locked/campus'], 'only for this test')).data, 'big');
  assert.equal((await unseal(text, 'only for this test')).data.agents, '<h1>Secret é</h1>');
  await assert.rejects(unseal(text, 'something else'));
});

test('the demonstration works on any day and has nobody real in it', () => {
  for (const day of ['2026-12-20', '2026-12-24', '2027-01-01', '2027-01-04', '2027-04-03', '2027-06-16']) {
    const ms = Date.parse(`${day}T12:00:00+02:00`), st = sample(ms);
    const s = handle(st, 'GET', 'state', {}, ms);
    assert.equal(s.enquiries.length, 4, day); assert.equal(s.messages.length, 2, day);
    assert.ok(s.spare && s.open.includes(s.spare), day);
    assert.match(s.reports[0].body, /Thandi Example/, day);
    for (const e of s.enquiries) { assert.match(e.phone, /^082 000 \d{4}$/); assert.match(e.email, /^$|@example\.com$/); }
  }
});
