/**
 * Locks the members' pages: private/*.html become docs/members.json and docs/locked/*.json.
 *   MEMBERS_PASSWORD=... node scripts/members.mjs lock     after changing a page, or to change the password
 *   MEMBERS_PASSWORD=... node scripts/members.mjs unlock   writes the pages back into private/, which git ignores
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BIG, lockPages } from '../docs/members.mjs';
import { unseal } from '../docs/platform/vault.mjs';

const at = (p) => new URL(`../${p}`, import.meta.url), read = (p) => readFileSync(at(p), 'utf8'), password = process.env.MEMBERS_PASSWORD;
if (!password) throw new Error('Set MEMBERS_PASSWORD first.');
if (process.argv[2] === 'lock') {
  const pages = Object.fromEntries(['hub', 'agents', 'savings', ...BIG].map((p) => [p, read(`private/${p}.html`)]));
  // The same password keeps the same key, so members who are signed in stay signed in.
  const old = await unseal(read('docs/members.json'), password).catch(() => null);
  for (const [file, text] of Object.entries(await lockPages(pages, password, old?.lock))) writeFileSync(at(`docs/${file}.json`), text);
} else if (process.argv[2] === 'unlock') {
  mkdirSync(at('private'), { recursive: true });
  const { data } = await unseal(read('docs/members.json'), password);
  for (const p of BIG) data[p] = (await unseal(read(`docs/locked/${p}.json`), password)).data;
  for (const [p, html] of Object.entries(data)) writeFileSync(at(`private/${p}.html`), html);
} else throw new Error('Say lock or unlock.');
