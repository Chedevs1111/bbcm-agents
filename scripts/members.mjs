/**
 * Locks the members' pages: private/agents.html and private/savings.html become docs/members.json.
 *   MEMBERS_PASSWORD=... node scripts/members.mjs lock     after changing a page, or to change the password
 *   MEMBERS_PASSWORD=... node scripts/members.mjs unlock   writes the pages back into private/, which git ignores
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { lockPages } from '../docs/members.mjs';
import { unseal } from '../docs/platform/vault.mjs';

const at = (p) => new URL(`../${p}`, import.meta.url), password = process.env.MEMBERS_PASSWORD, PAGES = ['agents', 'savings'];
if (!password) throw new Error('Set MEMBERS_PASSWORD first.');
if (process.argv[2] === 'lock') writeFileSync(at('docs/members.json'), await lockPages(Object.fromEntries(PAGES.map((p) => [p, readFileSync(at(`private/${p}.html`), 'utf8')])), password));
else if (process.argv[2] === 'unlock') { const { data } = await unseal(readFileSync(at('docs/members.json'), 'utf8'), password); mkdirSync(at('private'), { recursive: true }); for (const p of PAGES) writeFileSync(at(`private/${p}.html`), data[p]); } else throw new Error('Say lock or unlock.');
