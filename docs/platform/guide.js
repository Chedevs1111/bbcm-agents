// The guided demonstration. It presses the platform's real buttons, on made-up people.
import { api, demo, ready } from './api.js?v=4';

const $ = (id) => document.getElementById(id), view = $('view');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const press = (text) => [...view.querySelectorAll('button')].find((b) => b.textContent === text)?.click();
const look = (el) => el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
async function type(el, text) { if (!el) return; look(el); for (let i = 1; i <= 24; i += 1) { el.value = text.slice(0, Math.ceil((text.length * i) / 24)); await wait(30); } el.dispatchEvent(new Event('input', { bubbles: true })); }
const card = (name) => [...view.querySelectorAll('.item')].find((c) => c.querySelector('b').textContent === name);

// The screen changes just after the address does, so a step waits for its own screen.
const TITLE = { today: 'Today', desk: 'Enquiries', whatsapp: 'WhatsApp', email: 'Email', documents: 'Documents', reports: 'Reports', settings: 'Settings' };
const STEPS = [
  ['today', 'Start here every morning', 'Today counts the new people, the emails waiting, the consultations ahead and the tasks due. Press a number to go straight there.'],
  ['desk', 'A booking comes in', 'An attorney books on the website and their message reaches your WhatsApp. Copy it and paste it here. The platform fills in the details by itself.', 'Paste a booking', async () => {
    const { spare } = await (await api('GET', 'state')).json();
    const box = view.querySelector('details'); box.open = true;
    await type(box.querySelector('textarea'), `Website booking BBM-DEMO-0001\nName: Nomsa Madeup\nPhone: 082 000 5555\nEmail: nomsa@example.com\nHelp needed: Divorce\nConsultation: ${spare}\nMeet by: WhatsApp video`);
    await wait(1200); press('Add person'); await wait(500); look(card('Nomsa Madeup'));
  }],
  ['desk', 'Confirm it', 'Each person has a card. The message is already written: check it, open WhatsApp and press send there. The time is then taken, so nobody else can be given it. If names match someone on the other side of a matter, the card warns you.', 'Confirm a time', async () => {
    const c = card('Nomsa Madeup') ?? card('Pieter Sample'); look(c); await wait(700);
    const pick = c.querySelector('.acts select');
    if (pick) { pick.value = 'Confirm the time'; [...c.querySelectorAll('button')].find((b) => b.textContent === 'Open WhatsApp').click(); } else { const stage = c.querySelector('select'); stage.value = 'Consultation booked'; stage.dispatchEvent(new Event('change')); }
  }],
  ['whatsapp', 'Answer a WhatsApp', 'Paste a message that reached 083 762 7112. The agent works out what the person wants, adds them to the desk and prepares the reply. Follow-ups, attorneys and the automatic replies are on this screen too.', 'Paste a WhatsApp', async () => {
    const f = view.querySelector('#paste'); f.elements.phone.value = '082 000 8888'; f.elements.name.value = 'Musa Fabricated';
    await type(f.elements.text, 'Hello, I need an attorney for a client in Pretoria. Can you allocate one?'); await wait(900); f.querySelector('button').click(); await wait(600);
    look([...view.querySelectorAll('article.mail')].find((m) => m.textContent.includes('Musa Fabricated')));
  }],
  ['email', 'Answer an email', 'Paste an email sent to the firm. The platform works out what the person wants and prepares the reply. You read it, change what you like and send it from your own email.', 'Paste an email', async () => {
    const f = view.querySelector('form.mail'); f.elements.email.value = 'kabelo@example.com'; f.elements.name.value = 'Kabelo Invented'; f.elements.subject.value = 'Please help';
    await type(f.elements.text, 'Good day, I would like to book a consultation about a divorce.'); await wait(900); press('Prepare the reply'); await wait(600);
    look([...view.querySelectorAll('article.mail')].find((m) => m.textContent.includes('Kabelo Invented')));
  }],
  ['documents', 'Make a document', 'Choose a document, fill in the boxes and download it as a Word file. Drafts must be checked by an attorney before they go out.', 'Fill in a letter', async () => {
    [...view.querySelectorAll('.pick button')].find((b) => b.firstChild.textContent === 'Letter').click(); await wait(200);
    const boxes = view.querySelectorAll('form input:not([type=email]), form textarea');
    for (const [i, text] of ['Nomsa Madeup', 'Your consultation', 'Thank you for speaking to us. Please send us your marriage certificate when you can.', 'An attorney'].entries()) await type(boxes[i], text);
  }],
  ['reports', 'The daily report', 'From 17:00, Monday to Friday, the platform writes a report of the day while it is open. One button opens it in your email. You can also see the day so far at any time.', 'Show today so far', () => press('Show today so far')],
  ['settings', 'Keep it safe', 'What you save stays in your own browser, locked with your password. Make a backup every week, and sign out when you are done. That is the whole platform.'],
];

if (demo) ready.then(() => {
  const box = $('guide'), el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
  $('about').textContent = 'Demonstration with made-up people. Nothing here is saved or sent, and closing the page clears it.';
  let at = 0;
  const go = (n) => {
    at = n;
    const [tab, title, text, label, run] = STEPS[n];
    if (location.hash !== `#${tab}`) location.hash = tab;
    const acts = el('div', '', { className: 'acts' }), last = n === STEPS.length - 1;
    if (n) acts.append(el('button', 'Back', { type: 'button', onclick: () => go(n - 1) }));
    if (run) { const b = el('button', label, { type: 'button', onclick: async () => { b.disabled = true; try { while (!document.title.startsWith(TITLE[tab])) await wait(30); await run(); } finally { b.disabled = false; } } }); acts.append(b); }
    const next = el('button', last ? 'Open the real platform' : 'Next', { type: 'button', className: 'main', onclick: () => { if (last) location.href = './'; else go(n + 1); } });
    acts.append(next); if (!last) acts.append(el('a', 'Leave', { href: './', className: 'do' }));
    box.replaceChildren(el('small', `Demonstration, step ${n + 1} of ${STEPS.length}`), el('h2', title), el('p', text), acts);
  };
  box.hidden = false; document.body.classList.add('demo'); go(0);
});
