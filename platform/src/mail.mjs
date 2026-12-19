/**
 * Reads and sends email on the firm's own mailbox: a small IMAP reader, SMTP sender and MIME parser.
 * Each takes an open socket, so the tests can run them against a pretend mail server.
 */

const bytes = new TextEncoder();
const binary = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return s; };
const base64 = (u8) => btoa(binary(u8));
const wrap = (s) => s.replace(/.{76}(?=.)/g, '$&\r\n');

function wire(socket) {
  const reader = socket.readable.getReader(), writer = socket.writable.getWriter();
  let held = new Uint8Array(0);
  const more = async () => {
    const { value, done } = await reader.read();
    if (done) throw new Error('The mail server closed the connection');
    const joined = new Uint8Array(held.length + value.length);
    joined.set(held); joined.set(value, held.length); held = joined;
  };
  const take = (n) => { const out = held.slice(0, n); held = held.slice(n); return out; };
  return {
    async line() {
      let at;
      while ((at = held.indexOf(10)) < 0) await more();
      return binary(take(at + 1)).replace(/\r?\n$/, '');
    },
    async exactly(n) { while (held.length < n) await more(); return take(n); },
    send: (text) => writer.write(bytes.encode(`${text}\r\n`)),
    close: async () => { try { await socket.close(); } catch { /* already closed */ } },
  };
}

/** Never let a stuck mail server hold the agent up. */
const within = (ms, work) => {
  let timer;
  return Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error('The mail server took too long')), ms); })]).finally(() => clearTimeout(timer));
};

/**
 * New messages since `state` ({ validity, uid }), at most `limit`. The first time, it only notes where the
 * mailbox ends, so old email is never answered. Messages stay unread for the firm (BODY.PEEK).
 */
export function readInbox(socket, user, password, state, limit = 8) {
  const w = wire(socket);
  let n = 0;
  const run = async (command, safeName = command) => {
    const tag = `a${++n}`, lines = [], literals = [];
    await w.send(`${tag} ${command}`);
    for (;;) {
      const line = await w.line();
      const size = line.match(/\{(\d+)\}$/);
      if (size) literals.push(await w.exactly(Number(size[1])));
      if (line.startsWith(`${tag} `)) {
        if (!/^a\d+ OK/i.test(line)) throw new Error(`${safeName} refused: ${line.slice(tag.length + 1, 160)}`);
        return { lines, literals };
      }
      lines.push(line);
    }
  };
  const quote = (s) => `"${s.replace(/[\\"]/g, '\\$&')}"`;
  return within(25000, (async () => {
    await w.line();
    await run(`LOGIN ${quote(user)} ${quote(password)}`, 'Sign-in');
    const box = (await run('SELECT INBOX')).lines.join('\n');
    const validity = box.match(/UIDVALIDITY (\d+)/i)?.[1] ?? '0';
    const next = Number(box.match(/UIDNEXT (\d+)/i)?.[1] ?? 1);
    if (!state || state.validity !== validity) return { state: { validity, uid: next - 1 }, mail: [] };
    const found = (await run(`UID SEARCH UID ${state.uid + 1}:*`)).lines.filter((l) => /^\* SEARCH/i.test(l)).join(' ');
    const uids = (found.match(/\d+/g) ?? []).map(Number).filter((u) => u > state.uid).sort((a, b) => a - b).slice(0, limit);
    const mail = [];
    for (const uid of uids) {
      const { literals } = await run(`UID FETCH ${uid} (BODY.PEEK[]<0.120000>)`);
      if (literals[0]) mail.push({ uid, ...parseMail(binary(literals[0])) });
    }
    return { state: { validity, uid: uids.at(-1) ?? state.uid }, mail };
  })()).finally(() => w.close());
}

export function sendMail(socket, user, password, mail) {
  const w = wire(socket);
  const expect = async (code, step) => {
    let line;
    do { line = await w.line(); } while (/^\d{3}-/.test(line));
    if (!line.startsWith(String(code))) throw new Error(`${step} refused: ${line.slice(0, 160)}`);
  };
  const say = async (text, code, step) => { await w.send(text); await expect(code, step); };
  return within(25000, (async () => {
    await expect(220, 'Connection');
    await say('EHLO bbm-agents', 250, 'Greeting');
    await say(`AUTH PLAIN ${base64(bytes.encode(`\0${user}\0${password}`))}`, 235, 'Sign-in');
    await say(`MAIL FROM:<${user}>`, 250, 'Sender');
    await say(`RCPT TO:<${address(mail.to)}>`, 250, 'Recipient');
    await say('DATA', 354, 'Message');
    await say(`${buildMail(user, mail)}\r\n.`, 250, 'Message');
    await w.send('QUIT');
  })()).finally(() => w.close());
}

/** One plain email address, or an error. Nothing else may reach the mail server's command line. */
export function address(value) {
  const a = String(value ?? '').trim().toLowerCase();
  if (a.length > 120 || !/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(a)) throw new Error('That is not an email address');
  return a;
}

const word = (s) => { const t = String(s).replace(/[\r\n]+/g, ' ').slice(0, 180); return /^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${base64(bytes.encode(t))}?=`; };

/** mail: { to, subject, text, replyTo?, auto?, files?: [{ name, type, bytes }] } */
export function buildMail(user, mail) {
  const edge = `bbm-${crypto.randomUUID()}`;
  const part = (type, body, extra = '') => `--${edge}\r\nContent-Type: ${type}\r\nContent-Transfer-Encoding: base64\r\n${extra}\r\n${wrap(base64(body))}\r\n`;
  return [
    `From: BBM Legal <${user}>`, `To: <${address(mail.to)}>`, `Subject: ${word(mail.subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${user.split('@')[1]}>`,
    ...(/^<[^<>\s]+>$/.test(mail.replyTo ?? '') ? [`In-Reply-To: ${mail.replyTo}`, `References: ${mail.replyTo}`] : []),
    ...(mail.auto ? ['Auto-Submitted: auto-replied', 'X-Auto-Response-Suppress: All'] : []),
    'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${edge}"`, '',
    part('text/plain; charset=utf-8', bytes.encode(mail.text.replace(/\r?\n/g, '\r\n')))
      + (mail.files ?? []).map((f) => part(f.type, f.bytes, `Content-Disposition: attachment; filename="${f.name.replace(/[^\w. -]/g, '')}"\r\n`)).join('') + `--${edge}--`,
  ].join('\r\n');
}

const toBytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const decode = (u8, charset) => { try { return new TextDecoder(charset || 'utf-8').decode(u8); } catch { return new TextDecoder().decode(u8); } };
const unBase64 = (s) => { const t = s.replace(/[^A-Za-z0-9+/]/g, ''); try { return toBytes(atob(t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0)))); } catch { return new Uint8Array(0); } };
const unQuoted = (s) => toBytes(s.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
const words = (s) => decode(toBytes(s.replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, cs, how, t) =>
  binary(bytes.encode(decode(how.toLowerCase() === 'b' ? unBase64(t) : unQuoted(t.replaceAll('_', ' ')), cs))))));

function split(raw) {
  const at = raw.search(/\r?\n\r?\n/);
  const head = (at < 0 ? raw : raw.slice(0, at)).replace(/\r?\n[ \t]+/g, ' ');
  const headers = {};
  for (const line of head.split(/\r?\n/)) { const m = line.match(/^([\w-]+):\s*(.*)$/); if (m) headers[m[1].toLowerCase()] ??= m[2]; }
  return { headers, body: at < 0 ? '' : raw.slice(at).replace(/^\r?\n\r?\n/, '') };
}

function texts(raw, depth = 0) {
  const { headers, body } = split(raw);
  const type = headers['content-type'] ?? 'text/plain';
  const edge = type.match(/boundary="?([^";]+)"?/i)?.[1];
  if (/^multipart\//i.test(type) && edge && depth < 6) return body.split(`--${edge}`).slice(1).filter((p) => !p.startsWith('--')).flatMap((p) => texts(p.replace(/^\r?\n/, ''), depth + 1));
  if (!/^text\/(plain|html)/i.test(type) || /^attachment/i.test(headers['content-disposition'] ?? '')) return [];
  const how = (headers['content-transfer-encoding'] ?? '').toLowerCase();
  const text = decode(how === 'base64' ? unBase64(body) : how === 'quoted-printable' ? unQuoted(body) : toBytes(body), type.match(/charset="?([^";\s]+)/i)?.[1]);
  return [{ html: /^text\/html/i.test(type), text }];
}

const plain = (html) => html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

export function parseMail(raw) {
  const { headers } = split(raw);
  const all = texts(raw);
  const best = all.find((t) => !t.html) ?? all[0];
  const from = words(headers.from ?? '');
  const email = (from.match(/<([^<>\s]+@[^<>\s]+)>/) ?? from.match(/([^\s<>"]+@[^\s<>"]+)/))?.[1]?.toLowerCase() ?? '';
  return {
    headers, email, name: from.replace(/<[^>]*>/, '').replace(/"/g, '').trim().replace(/^\S+@\S+$/, ''),
    subject: words(headers.subject ?? ''), messageId: headers['message-id'] ?? '',
    text: (best ? (best.html ? plain(best.text) : best.text) : '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000),
  };
}
