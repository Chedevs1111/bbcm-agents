/**
 * The members' login. members.json holds the Agents and Savings pages, locked with the members' password.
 * The password itself is never published. Because the locked file is public, only a long password makes it hard to guess.
 */
import { makeKey, seal, unseal } from './platform/vault.mjs?v=2';

const KEY = 'bbm-member';
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const box = async () => { const r = await fetch(new URL('members.json', import.meta.url)); if (!r.ok) throw new Error('The login could not load. Please try again.'); return r.text(); };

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

export async function signedIn() {
  const kept = sessionStorage.getItem(KEY);
  if (!kept) return null;
  try {
    const { iv, data } = JSON.parse(await box());
    const key = await crypto.subtle.importKey('raw', bytes(kept), 'AES-GCM', false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(data))));
  } catch { sessionStorage.removeItem(KEY); return null; }
}
export const forget = () => sessionStorage.removeItem(KEY);

export const lockPages = async (pages, password) => seal(pages, await makeKey(password));

/** On the Agents and Savings addresses: ask for the password, then show the real page in place of the login. */
export async function openPage(name) {
  const form = document.getElementById('gate'), wrong = document.getElementById('wrong'), go = form.querySelector('button');
  const show = (pages) => { document.open(); document.write(pages[name]); document.close(); };
  const pages = await signedIn();
  if (pages) return show(pages);
  form.hidden = false; form.elements.password.focus();
  form.onsubmit = async (e) => {
    e.preventDefault(); go.disabled = true; wrong.textContent = '';
    try { const found = await signIn(form.elements.password.value); if (found) return show(found); wrong.textContent = 'That password is not right.'; } catch (err) { wrong.textContent = err.message; }
    go.disabled = false; form.elements.password.select();
  };
}
