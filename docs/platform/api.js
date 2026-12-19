// On GitHub there is no server: the data stays on this device, locked with the password. desk.mjs answers the screens.
import { blank, handle, tick } from './desk.mjs';
import { isSealed, makeKey, seal, unseal } from './vault.mjs';

const KEY = 'bbm-platform', OLD = 'bbm-enquiries';
let st, lock, saved = Promise.resolve();
// One after the other, so an older copy can never overwrite a newer one.
const persist = () => (saved = saved.catch(() => {}).then(async () => {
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

export const signOut = () => location.reload();
export const backup = () => new Blob([localStorage.getItem(KEY)], { type: 'application/json' });
export function restore(text) { if (!isSealed(text)) throw new Error('That file is not a platform backup.'); localStorage.setItem(KEY, text); location.reload(); }
export async function changePassword(now, next) {
  if (next.length < 12) throw new Error('Use 12 characters or more.');
  await saved;
  try { await unseal(localStorage.getItem(KEY), now); } catch { throw new Error('The current password is not right.'); }
  lock = await makeKey(next); await persist();
}

/** Settles once the right password was typed. The first time, it sets the password and brings in the old, unlocked desk. */
export const ready = new Promise((open) => {
  const form = document.getElementById('gate'), wrong = document.getElementById('wrong'), go = form.querySelector('button.main'), erase = document.getElementById('erase');
  const stored = localStorage.getItem(KEY), first = !stored;
  form.hidden = false;
  if (first) {
    document.getElementById('title').textContent = 'Choose a password';
    document.getElementById('hint').textContent = 'It locks everything saved here. Nobody can recover it, so write it down and keep it safe.';
    document.getElementById('again').hidden = false; form.elements.again.required = true; form.elements.password.autocomplete = 'new-password'; form.elements.password.minLength = 12;
  } else erase.hidden = false;
  erase.querySelector('button').onclick = () => { if (confirm('Erase everything saved here? Without a backup it cannot be brought back.') && prompt('Type ERASE to erase it.') === 'ERASE') { localStorage.removeItem(KEY); location.reload(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const password = form.elements.password.value;
    wrong.textContent = '';
    if (first && password.length < 12) { wrong.textContent = 'Use 12 characters or more.'; return; }
    if (first && password !== form.elements.again.value) { wrong.textContent = 'The two passwords are not the same.'; return; }
    go.disabled = true;
    try {
      if (first) {
        st = blank(); lock = await makeKey(password);
        const old = localStorage.getItem(OLD);
        if (old) for (const p of JSON.parse(old)) try { handle(st, 'POST', 'enquiries', p); } catch { handle(st, 'POST', 'enquiries', { ...p, ref: '', status: 'New', email: '', slot: '', note: `${p.note ?? ''} Check this person's booking: ${p.slot ?? ''}` }); }
        await persist();
        // The unlocked copy goes only once the locked one has been opened again successfully.
        const check = await unseal(localStorage.getItem(KEY), password);
        if (old && check.data.enquiries.length === JSON.parse(old).length) localStorage.removeItem(OLD);
      } else ({ data: st, lock } = await unseal(stored, password));
    } catch (err) {
      wrong.textContent = first ? `The platform could not be set up: ${err.message}. Nothing was lost.` : 'That password is not right.';
      if (first) localStorage.removeItem(KEY);
      go.disabled = false; form.elements.password.select(); return;
    }
    // Locked again after 30 quiet minutes, or when another tab changes the data.
    let quiet;
    const wake = () => { clearTimeout(quiet); quiet = setTimeout(signOut, 30 * 60e3); };
    for (const t of ['pointerdown', 'keydown', 'scroll']) addEventListener(t, wake, { passive: true });
    wake(); addEventListener('storage', (ev) => { if (ev.key === KEY) signOut(); });
    open();
  };
});
