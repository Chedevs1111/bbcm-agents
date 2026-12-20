// With the server: every request needs the sign-in cookie.
export const demo = false;
export const ready = Promise.resolve();
export async function api(method, path, body) {
  const res = await fetch(`/api/${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  if (res.status === 401) { location.replace('/login.html'); return new Promise(() => {}); }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'That did not work. Please try again.');
  return res;
}
export async function signOut() { await api('POST', 'logout', {}); location.replace('/login.html'); }
export const backup = null, restore = null, changePassword = null;
