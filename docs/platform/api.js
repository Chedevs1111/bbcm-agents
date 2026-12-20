// On GitHub there is no server: the data stays on this device, locked with the password. desk.mjs answers the screens.
import { forget, signedIn, signIn } from '../members.mjs?v=3';
import { sample } from './demo.mjs?v=3';
import { blank, handle, tick } from './desk.mjs?v=3';
import { isSealed, makeKey, seal, unseal } from './vault.mjs?v=3';

/** The demonstration: made-up people, kept in memory only. Nothing is saved, sent or read from the real desk. */
export const demo = new URLSearchParams(location.search).has('demo');
const notHere = () => { if (demo) throw new Error('Not in the demonstration. It works on the real platform.'); };

const KEY = 'bbm-platform', OLD = 'bbm-enquiries';
let st, lock, saved = Promise.resolve();
// One after the other, so an older copy can never overwrite a newer one.
const persist = async () => demo || (saved = saved.catch(() => {}).then(async () => {
  const text = await seal(st, lock);
  try { localStorage.setItem(KEY, text); } catch { throw new Error('This browser could not save the change. Make a backup under Settings now.'); }
}));

export async function api(method, path, body) {
  if (method === 'GET') { if (tick(st)) await persist(); return { json: async () => handle(st, method, path) }; }
  const before = structuredClone(st);
  let result;
  try { result = handle(st, method, path, body); await persist(); } catch (e) { st = before; throw e; }
  return { json: async () => result, blob: async () => new Blob([result.bytes], { type: result.type }), headers: new Headers({ 'content-disposition': `attachment; filename="${result.name ?? ''}"` }) };
}

export const signOut = () => { forget(); location.reload(); };
export const backup = () => notHere() ?? new Blob([localStorage.getItem(KEY)], { type: 'application/json' });
export function restore(text) { notHere(); if (!isSealed(text)) throw new Error('That file is not a platform backup.'); localStorage.setItem(KEY, text); location.reload(); }
export async function changePassword(now, next) {
  notHere();
  if (next.length < 12 && !(await signIn(next))) throw new Error('Use 12 characters or more.');
  await saved;
  try { await unseal(localStorage.getItem(KEY), now); } catch { throw new Error('The current password is not right.'); }
  lock = await makeKey(next); await persist();
}

/** Settles once a member signed in. The first time in this browser, it also sets up the desk and brings in the old, unlocked one. */
export const ready = new Promise((open) => {
  const form = document.getElementById('gate'), wrong = document.getElementById('wrong'), go = form.querySelector('button.main'), erase = document.getElementById('erase');
  const stored = localStorage.getItem(KEY), first = !stored;
  const start = () => {
    // Locked again after 30 quiet minutes, or when another tab changes the data.
    let quiet;
    const wake = () => { clearTimeout(quiet); quiet = setTimeout(signOut, 30 * 60e3); };
    for (const t of ['pointerdown', 'keydown', 'scroll']) addEventListener(t, wake, { passive: true });
    wake(); if (!demo) addEventListener('storage', (ev) => { if (ev.key === KEY) location.reload(); });
    open();
  };
  const setUp = async (password) => {
    st = blank(); lock = await makeKey(password);
    const old = localStorage.getItem(OLD);
    if (old) for (const p of JSON.parse(old)) try { handle(st, 'POST', 'enquiries', p); } catch { handle(st, 'POST', 'enquiries', { ...p, ref: '', status: 'New', email: '', slot: '', note: `${p.note ?? ''} Check this person's booking: ${p.slot ?? ''}` }); }
    try {
      await persist();
      // The unlocked copy goes only once the locked one has been opened again successfully.
      const check = await unseal(localStorage.getItem(KEY), password);
      if (old && check.data.enquiries.length === JSON.parse(old).length) localStorage.removeItem(OLD);
    } catch (err) { localStorage.removeItem(KEY); throw new Error(`The platform could not be set up: ${err.message}. Nothing was lost.`); }
  };
  const ask = () => {
    form.hidden = false; form.elements.password.focus();
    if (demo) document.getElementById('hint').textContent = 'Sign in to see the demonstration. It uses made-up people.';
    else if (first) document.getElementById('hint').textContent = 'For BBM Legal members only. What you save in this browser will be locked with this password.';
    else erase.hidden = false;
  };
  erase.querySelector('button').onclick = () => { if (confirm('Erase everything saved here? Without a backup it cannot be brought back.') && prompt('Type ERASE to erase it.') === 'ERASE') { localStorage.removeItem(KEY); location.reload(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const password = form.elements.password.value;
    wrong.textContent = ''; go.disabled = true;
    try {
      if (demo || first) {
        if (!(await signIn(password))) throw new Error('That password is not right.');
        if (demo) st = sample(); else await setUp(password);
      } else {
        const mine = await unseal(stored, password).catch(() => null), member = await signIn(password).catch(() => null);
        if (!mine) { forget(); throw new Error(member ? 'This browser was set up with its own password. Sign in with that one, then change it under Settings.' : 'That password is not right.'); }
        ({ data: st, lock } = mine);
      }
    } catch (err) { wrong.textContent = err.message; go.disabled = false; form.elements.password.select(); return; }
    start();
  };
  // Someone who already signed in does not have to do it again for the demonstration.
  if (demo) signedIn().then((ok) => { if (ok) { st = sample(); start(); } else ask(); }); else ask();
});
