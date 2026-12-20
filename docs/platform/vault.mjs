/**
 * Locks the platform's data with the password. Nothing here stores the password or can recover it.
 * PBKDF2 makes each guess slow; AES-GCM hides the data and notices if the saved copy was changed.
 */
const ROUNDS = 600_000;
const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function makeKey(password, salt = crypto.getRandomValues(new Uint8Array(16)), keep = false) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return { salt, key: await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, keep, ['encrypt', 'decrypt']) };
}

export async function seal(data, { key, salt }) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  return JSON.stringify({ bbm: 1, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(locked)) });
}

/** { data, lock } or an error when the password is wrong or the copy is damaged. */
export async function unseal(text, password) {
  const box = JSON.parse(text), lock = await makeKey(password, bytes(box.salt));
  const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, lock.key, bytes(box.data));
  return { data: JSON.parse(new TextDecoder().decode(open)), lock };
}

export const isSealed = (text) => { try { const b = JSON.parse(text); return b.bbm === 1 && [b.salt, b.iv, b.data].every((v) => typeof v === 'string'); } catch { return false; } };
