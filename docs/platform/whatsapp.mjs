/**
 * The WhatsApp side of the desk: what a message wants, the reply to prepare, the follow-ups, and who could take a matter.
 * No page code here, so every rule can be tested. Nothing is sent from here: a person presses send in WhatsApp.
 */
import { conflicts, slotText } from './enquiries.mjs';

const URGENT = /\b(danger|abus\w+|violen\w+|assault\w*|threat\w*|hit (me|her|him)|hurt|scared|afraid|not safe|unsafe|protection order|kidnap\w*|suicid\w*)\b/i;

/** Texts to paste into the WhatsApp Business app, which then sends them by itself. {next} becomes the next open day. */
export const AUTOMATIC = {
  greeting: ['Greeting message', 'Good day, and thank you for contacting BBM Legal. This is an automatic reply.\n\nWe mediate family matters for attorneys, and allocate attorneys to matters. Please reply with a number:\n1. Refer a matter\n2. Request an attorney\n3. Book a call\n4. Ask about fees\n\nA person will answer you. If anyone is in danger, call 10111.'],
  away: ['Away message', 'Good day, and thank you for contacting BBM Legal. This is an automatic reply. We are away at the moment and will answer from {next}.\n\nTo refer a matter now, use the assistant on our website: https://chedevs1111.github.io/bbcm-website/\n\nIf anyone is in danger, call 10111 or 0800 428 428.'],
};

/** Quick replies: the shortcut to type in the WhatsApp Business app, the words that call for it, and the text. First match wins. */
export const QUICK = {
  fees: ['Fees', /^\W*4\W*$|\b(costs?|fees?|price|charge|quote|how much)\b/i, 'Fees depend on the matter. Please send us the type of matter, the court and what is in dispute, and we will send you a written quote before you decide.'],
  call: ['Book a call', /^\W*3\W*$|\b(book|booking|appointment|consultation|available times?)\b/i, 'These times are open for a call: {times}. Which suits you?'],
  attorney: ['Request an attorney', /^\W*2\W*$|\b(allocat\w*|need an? (attorney|lawyer)|correspondent|unrepresented)\b/i, 'We can look for an attorney. Please send us the type of matter, the court or area, the language, and the names of both sides so that we can check for conflicts.'],
  documents: ['What to send', /\b(documents?|papers|checklist|what (must|do) i (bring|send))\b/i, "Please send us the names of both sides, who represents each of them, the court and case number if there is one, and a short list of what is in dispute."],
  hours: ['Hours and video', /\b(hours|open|closed|address|office|online|video|remote)\b/i, 'We work on weekdays, by phone and video, so nobody has to travel. Our next open day is {next}.'],
  refer: ['Refer a matter', /^\W*1\W*$|\b(mediat\w*|refer\w*|dispute|settle\w*|divorce|maintenance|children)\b/i, 'Thank you. To set up a mediation, please send us the names of both sides, who represents each of them, the court and case number if there is one, and what is in dispute. We check for conflicts first and then reply about the next step.'],
};
const SAFETY = 'If anyone is in danger, please call the police on 10111 now, or the Gender-Based Violence Command Centre on 0800 428 428, day and night. When you are safe, tell us the best way to reach you.';

export function fill(text, open) {
  const next = open[0] ? slotText(open[0]).split(' at ')[0] : 'our next open day';
  return text.replaceAll('{next}', next).replaceAll('{times}', open.length ? open.slice(0, 3).map(slotText).join('; ') : 'none in the next few weeks, so a person will contact you');
}

/** text → { want, urgent, reply }. `texts` holds the wording the firm changed. */
export function readWhatsApp(text, open, texts = {}) {
  if (URGENT.test(text)) return { want: 'Safety', urgent: true, reply: SAFETY };
  const key = Object.keys(QUICK).find((k) => QUICK[k][1].test(text));
  return key ? { want: QUICK[key][0], urgent: false, reply: fill(texts[key] || QUICK[key][2], open) } : { want: 'A person must answer', urgent: false, reply: '' };
}

/** Three follow-ups, then it stops: days to wait before each one, and the text. */
export const FOLLOW = [
  [2, 'We are following up on your message. Would you still like us to help with this matter?'],
  [3, 'We have not heard from you yet. If it helps, we can call you or meet by video.'],
  [5, 'This is our last message about your enquiry. We will close it for now. You are welcome to contact us again at any time.'],
];

const low = (v) => String(v ?? '').toLowerCase().trim();
const words = (v) => low(v).split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
/** Why an attorney may not take a matter, or ''. One attorney never acts for both sides. */
export function barred(attorney, matter, all) {
  const names = [matter.name, matter.other].map(low).filter(Boolean);
  if (words(attorney.conflicts).some((n) => names.includes(n))) return 'has a conflict with a name in this matter';
  if (conflicts(matter, all).some((o) => o.attorney === attorney.id)) return 'already acts for the other side';
  return '';
}

/** Attorneys who could take a matter, best first. Someone who is away or has a conflict is left out. */
export function suggest(matter, attorneys, all) {
  const has = (list, value) => value && words(list).some((x) => low(value).includes(x) || x.includes(low(value)));
  const load = (a) => all.filter((e) => e.attorney === a.id && e.status !== 'Closed').length;
  return attorneys.filter((a) => a.available === 'Yes' && !barred(a, matter, all))
    .map((a) => ({ attorney: a, why: [has(a.matters, matter.topic) && 'type of matter', has(a.areas, matter.area) && 'area'].filter(Boolean), load: load(a) }))
    .sort((a, b) => b.why.length - a.why.length || a.load - b.load);
}
