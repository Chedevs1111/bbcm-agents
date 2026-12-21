/** Made-up people for the demonstration. Built with the platform's own rules, as if it all came in on the last working day. */
import { addDays, clock, openSlots } from './agent.mjs';
import { blank, handle, writeReport } from './desk.mjs?v=5';

export function sample(ms = Date.now()) {
  const st = blank(), today = clock(ms).day;
  let back = 1;
  while ([0, 6].includes(clock(ms - back * 864e5).weekday)) back += 1;
  const then = ms - back * 864e5, day = clock(then).day;
  const run = (path, body) => handle(st, 'POST', path, body, then);
  const [a, b, c] = openSlots(st.settings, [], today);
  run('enquiries', { name: 'Thandi Example', phone: '082 000 1111', email: 'thandi@example.com', topic: 'Divorce', safe: 'WhatsApp or phone', slot: a, how: 'Phone call', status: 'Consultation booked' });
  run('enquiries', { name: 'Pieter Sample', phone: '082 000 2222', topic: 'Care and contact', safe: 'Phone call only', slot: b, how: 'Phone call' });
  run('enquiries', { name: 'Aisha Placeholder', phone: '082 000 3333', email: 'aisha@example.com', topic: 'Maintenance', safe: 'WhatsApp only', status: 'Contacted', follow: today, note: 'Waiting for payslips' });
  run('enquiries', { name: 'Sipho Testman', phone: '082 000 4444', topic: 'Divorce', status: 'Client' });
  run('messages', { email: 'lerato@example.com', name: 'Lerato Demo', subject: 'Consultation', text: 'Good day, can I book a consultation next week?' });
  run('messages', { email: 'johan@example.com', name: 'Johan Pretend', subject: 'What must I bring?', text: 'Please send me the document checklist.' });
  run('attorneys', { name: 'Naledi Fictional', firm: 'Fictional Attorneys', phone: '082 000 7001', matters: 'Children, Divorce', areas: 'Pretoria', languages: 'English, isiZulu' });
  run('attorneys', { name: 'Willem Imaginary', firm: 'Imaginary Inc', phone: '082 000 7002', matters: 'Property and pensions', areas: 'Johannesburg', languages: 'English, Afrikaans' });
  run('chats', { phone: '082 000 6666', name: 'Zanele Pretence', text: 'Good day, what do you charge for a mediation?' });
  run('tasks', { title: 'Call the court about a hearing date', due: today });
  run('tasks', { title: 'Prepare the file for Thandi Example', due: addDays(today, 1) });
  st.reports.push({ day, body: writeReport(st, day), emailed: 1 });
  st.spare = c; // a time nobody has, for the booking the guide brings in
  return st;
}
