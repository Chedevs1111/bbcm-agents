/**
 * Enquiry desk logic (docs/enquiries.html): reading a website enquiry, spotting a possible
 * conflict, and exporting to the register's Enquiries tab. No page code here, so it can be tested.
 */

export const STATUSES = ['New', 'Contacted', 'Consultation booked', 'Client', 'Closed'];

const LABELS = {
  name: /^name:\s*(.+)$/im,
  phone: /^(?:phone|whatsapp):\s*(.+)$/im,
  email: /^email:\s*(\S+@\S+)\s*$/im,
  firm: /^firm:\s*(.+)$/im,
  area: /^court or area:\s*(.+)$/im,
  want: /^request:\s*(.+)$/im,
  progress: /^stage:\s*(.+)$/im,
  topic: /^help needed:\s*(.+)$/im,
  time: /^best time to call:\s*(.+)$/im,
  safe: /^safest way to reach me:\s*(.+)$/im,
  slot: /^consultation:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$/im,
  how: /^meet by:\s*(.+)$/im,
  ref: /^website (?:enquiry|booking) (BBM-\S+)/im,
};

/** Read the "Label: value" lines the website puts into WhatsApp and email. Missing ones are ''. */
export function readEnquiry(text) {
  return Object.fromEntries(
    Object.entries(LABELS).map(([key, pattern]) => [key, String(text).match(pattern)?.[1].trim() ?? '']),
  );
}

/** A South African number in the international form WhatsApp links need, or '' if it is not usable. */
export function waNumber(phone) {
  const digits = String(phone).replace(/\D/g, '').replace(/^00/, '');
  const full = /^0\d{9}$/.test(digits) ? `27${digits.slice(1)}` : digits;
  return /^[1-9]\d{9,14}$/.test(full) ? full : '';
}

const same = (a, b) => {
  const tidy = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  return tidy(a) !== '' && tidy(a) === tidy(b);
};

/** Other enquiries in which this person is the other side, or whose own name is this one's other party. */
export function conflicts(enquiry, all) {
  return all.filter((o) => o.id !== enquiry.id && (same(o.other, enquiry.name) || same(o.name, enquiry.other)));
}

/** Confirmed consultations at the same time as this one. */
export function doubleBooked(enquiry, all) {
  return all.filter((o) => o.id !== enquiry.id && o.slot && o.slot === enquiry.slot && o.status === 'Consultation booked');
}

/** "2026-12-22 11:00" in words. Slots are South African time, whatever the device is set to. */
export function slotText(slot) {
  const [day, time] = slot.split(' ');
  return `${new Date(`${day}T12:00Z`).toLocaleDateString('en-ZA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })} at ${time}`;
}

/** A one-hour calendar entry with a reminder an hour before. It says who, not why: calendars are often shared. */
export function toIcs(enquiry) {
  const start = Date.parse(`${enquiry.slot.replace(' ', 'T')}:00+02:00`);
  const stamp = (t) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const safe = (s) => String(s ?? '').replace(/[\\;,]/g, '\\$&').replace(/[\r\n]+/g, ' ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BBM Legal//Enquiry desk//EN', 'BEGIN:VEVENT', `UID:${enquiry.id}@bbm-legal`,
    `DTSTAMP:${stamp(start)}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + 36e5)}`,
    `SUMMARY:${safe(`Consultation: ${enquiry.name}`)}`, `DESCRIPTION:${safe([enquiry.ref, enquiry.how, enquiry.phone].filter(Boolean).join(' - '))}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Consultation', 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

/** What the client said is safe decides which buttons the desk shows. */
export function canUse(safe) {
  if (/i will contact you/i.test(safe)) return { whatsapp: false, call: false };
  return { whatsapp: !/phone call only/i.test(safe), call: !/whatsapp only/i.test(safe) };
}

// A cell starting with one of these would run as a formula in Google Sheets or Excel.
const cell = (value) => {
  const s = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

/** CSV with exactly the columns of register/Enquiries.csv. */
export function toCsv(all) {
  const head = 'Received at,Name,WhatsApp,Matter type,Summary,Conflict result,Consultation slot,Status';
  return [head, ...all.map((e) => [
    e.received, e.name, waNumber(e.phone) || e.phone, e.topic,
    [e.ref, e.want, e.firm && `Firm: ${e.firm}`, e.area && `Area: ${e.area}`, e.safe && `Contact: ${e.safe}`, e.time && `Best time: ${e.time}`, e.note].filter(Boolean).join('; '),
    conflicts(e, all).length ? 'possible conflict' : 'none found', e.status === 'Consultation booked' ? e.slot : '', e.status,
  ].map(cell).join(','))].join('\n');
}
