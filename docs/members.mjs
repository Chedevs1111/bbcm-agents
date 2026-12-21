/**
 * The members' login. members.json holds the small pages and locked/ holds the two big platforms, all locked with one key.
 * The password itself is never published. Because the locked file is public, only a long password makes it hard to guess.
 */
import { makeKey, seal, unseal } from './platform/vault.mjs?v=4';

const KEY = 'bbm-member';
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
// no-cache: always asks whether the file changed, so old and new locks never mix.
const box = async (file = 'members') => { const r = await fetch(new URL(`${file}.json`, import.meta.url), { cache: 'no-cache' }); if (!r.ok) throw new Error('The page could not load. Please try again.'); return r.text(); };

/** The pages when the password is right, otherwise null. Stays open until this tab is closed or signed out. */
export async function signIn(password) {
  const text = await box();
  let open;
  try { open = await unseal(text, password); } catch { return null; }
  // What is kept for this tab is a key made from the password, never the password.
  const key = await crypto.subtle.exportKey('raw', (await makeKey(password, open.lock.salt, true)).key);
  sessionStorage.setItem(KEY, b64(new Uint8Array(key)));
  return open.data;
}

const openBox = async (file) => {
  const { iv, data } = JSON.parse(await box(file));
  const key = await crypto.subtle.importKey('raw', bytes(sessionStorage.getItem(KEY)), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(data))));
};

export async function signedIn() {
  if (!sessionStorage.getItem(KEY)) return null;
  try { return await openBox(); } catch { sessionStorage.removeItem(KEY); return null; }
}
export const forget = () => sessionStorage.removeItem(KEY);

export const BIG = ['legal', 'legal-documents', 'campus'];

/** { file: locked text }. The big pages get a file each, so signing in stays quick. Pass the old lock to keep its key. */
export async function lockPages(pages, password, lock) {
  lock ??= await makeKey(password);
  const out = { members: await seal(Object.fromEntries(Object.entries(pages).filter(([p]) => !BIG.includes(p))), lock) };
  for (const p of BIG) if (pages[p]) out[`locked/${p}`] = await seal(pages[p], lock);
  return out;
}

/** On each members' address: ask for the password, then show the real page in place of the login. */
export async function openPage(name) {
  const form = document.getElementById('gate'), wrong = document.getElementById('wrong'), go = form.querySelector('button');
  const show = async (pages) => { const page = pages[name] ?? await openBox(`locked/${name}`); document.open(); document.write(page); document.close(); };
  const pages = await signedIn();
  if (pages) try { return await show(pages); } catch (err) { wrong.textContent = err.message; }
  form.hidden = false; form.elements.password.focus();
  form.onsubmit = async (e) => {
    e.preventDefault(); go.disabled = true; wrong.textContent = '';
    try { const found = await signIn(form.elements.password.value); if (found) return await show(found); wrong.textContent = 'That password is not right.'; } catch (err) { wrong.textContent = err.message; }
    go.disabled = false; form.elements.password.select();
  };
}
