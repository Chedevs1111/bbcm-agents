/**
 * The firm's documents, made as Word files so an attorney can still edit them.
 * `auto: true` may go to anyone who emails for it: blank forms and general information only.
 * Everything else is made by the firm inside the platform and starts as a draft.
 */

const H = (t) => ({ h: t }), P = (t) => ({ p: t }), L = (...items) => items.map((t) => ({ li: t })), F = (...labels) => ({ rows: labels.map((l) => [l, '']) });
const NOTE = P('This is general information, not legal advice. Asking for it does not make you a client of BBM Legal.');
const DRAFT = P('DRAFT: an attorney must check and approve this document before it is used.');

export const DOCUMENTS = [
  {
    id: 'checklist', title: 'Document checklist', auto: true, words: /check ?list|what (documents|papers)|which documents|documents? (do )?i need/i, fields: [],
    build: () => [P('Bring what you have to your first consultation. Come anyway if you do not have everything.'),
      H('About you'), ...L('Your ID document', 'Your marriage certificate', 'Your antenuptial contract, if you signed one'),
      H('About the children'), ...L('Birth certificates', 'School and medical costs', 'Any court order about the children or maintenance'),
      H('About money and property'), ...L('Payslips and bank statements for three months', 'Pension or retirement fund statements', 'Bond, vehicle and account statements', 'A list of what you each own and owe'),
      H('Court papers'), ...L('Anything you received from a court or a sheriff, and the date you received it'), NOTE],
  },
  {
    id: 'client-form', title: 'Client information form', auto: true, words: /(client|information|intake|personal) (information )?form/i, fields: [],
    build: () => [P('Complete what you can and bring it to your consultation. If you are worried someone may see it, leave it blank and tell us in person.'),
      H('Your details'), F('Full names', 'Phone number', 'Safest way to reach you', 'Home town', 'Work'),
      H('Your marriage'), F('Date and place of marriage', 'In or out of community of property', 'Accrual applies (yes, no or unsure)', 'Date you separated, if you have'),
      H('Children'), F('Names and ages', 'Who they live with now'), H('The other person'), F('Full names', 'Their attorney, if they have one'), NOTE],
  },
  {
    id: 'budget', title: 'Monthly income and expenses form', auto: true, words: /income|expense|budget|maintenance form/i, fields: [],
    build: () => [P('Fill in the amounts for an ordinary month. Keep slips and statements that support them.'),
      H('Income each month (R)'), F('Salary after deductions', 'Other income', 'Grants or maintenance received', 'Total'),
      H('Expenses each month (R)'), F('Rent or bond', 'Water, electricity and rates', 'Food and household', 'School and childcare', 'Medical', 'Transport', 'Clothing', 'Insurance', 'Debt repayments', 'Other', 'Total'), NOTE],
  },
  {
    id: 'guide', title: 'What to expect in a divorce', auto: true, words: /what (to|can i|should i) expect|divorce (guide|process|steps)|how does (a )?divorce/i, fields: [],
    build: () => [P('Every matter is different. These are the usual steps.'),
      H('1. First conversation'), P('We hear your story, check for conflicts and explain your options.'),
      H('2. Summons'), P('One spouse asks the court for a divorce by having a summons served on the other by the sheriff.'),
      H('3. Reply'), P('The other spouse has a limited time to say whether they will defend it. The time is written in the summons. Do not wait: get advice as soon as you receive papers.'),
      H('4. Settlement or trial'), P('Many couples agree on the children, maintenance and property, and the court can make that agreement an order. If they cannot agree, a judge or magistrate decides.'),
      H('5. Divorce order'), P('The marriage ends when the court grants the order.'),
      H('If you are not safe'), P('Call the police on 10111, or the Gender-Based Violence Command Centre on 0800 428 428, day and night.'), NOTE],
  },
  {
    id: 'letter', title: 'Letter', fields: ['To', 'Subject', 'Message', 'Signed by'],
    build: (d) => [P(d.To), H(d.Subject), ...d.Message.split(/\n+/).map(P), P('Yours faithfully'), P(''), P(d['Signed by']), P('BBM Legal')],
  },
  {
    id: 'consultation', title: 'Consultation confirmation', fields: ['Client', 'Day and time', 'Meeting by'],
    build: (d) => [P(`Dear ${d.Client}`), P(`This confirms your consultation with BBM Legal on ${d['Day and time']}, by ${d['Meeting by']}.`), P('Please have the names of both sides and the case number ready, if there is one. To change the time, call or WhatsApp 083 762 7112.'), P('BBM Legal')],
  },
  {
    id: 'engagement', title: 'Engagement letter (draft)', fields: ['Client', 'Matter', 'Work to be done', 'Fees', 'Attorney'],
    build: (d) => [DRAFT, P(`Dear ${d.Client}`), H(d.Matter), P('Thank you for asking BBM Legal to act for you. This letter records what we agreed.'), H('What we will do'), P(d['Work to be done']),
      H('Fees'), P(d.Fees), H('Your information'), P('We use your personal information to act for you and to meet our legal duties, as the Protection of Personal Information Act 4 of 2013 requires.'),
      H('Agreement'), { rows: [['Client signature', ''], ['Date', ''], ['Attorney', d.Attorney], ['Attorney signature', '']] }],
  },
  {
    id: 'authority', title: 'Authority to act (draft)', fields: ['Client', 'ID number', 'Matter', 'Attorney'],
    build: (d) => [DRAFT, P(`I, ${d.Client}, ID number ${d['ID number']}, authorise ${d.Attorney} of BBM Legal to act for me in this matter:`), P(d.Matter), H('Limits'), P('My attorney must have my instructions before settling or ending the matter.'),
      { rows: [['Signed at', ''], ['Date', ''], ['Signature', ''], ['Witness 1', ''], ['Witness 2', '']] }],
  },
];

const esc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (t, o = '') => `<w:r><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>${o}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const para = (r, o = '') => `<w:p><w:pPr>${o}</w:pPr>${r}</w:p>`;
const border = (c) => ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="${c}"/>`).join('');
const cell = (w, r) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${para(r, '<w:spacing w:before="90" w:after="90"/>')}</w:tc>`;
const block = (b) =>
  b.h !== undefined ? para(run(b.h, '<w:color w:val="8A6A12"/><w:sz w:val="28"/>'), '<w:keepNext/><w:spacing w:before="300" w:after="100"/>')
    : b.li !== undefined ? para(run(`\u2610  ${b.li}`, '<w:sz w:val="22"/>'), '<w:spacing w:after="80"/><w:ind w:left="360" w:hanging="360"/>')
      : b.rows ? `<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblBorders>${border('C9B98A')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="140" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="3400"/><w:gridCol w:w="5626"/></w:tblGrid>${b.rows.map(([l, v]) => `<w:tr>${cell(3400, run(l, '<w:b/><w:sz w:val="20"/>'))}${cell(5626, run(v, '<w:sz w:val="22"/>'))}</w:tr>`).join('')}</w:tbl>${para('')}`
        : para(run(b.p, '<w:sz w:val="22"/>'), '<w:spacing w:after="160" w:line="300" w:lineRule="auto"/>');

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const PKG = 'http://schemas.openxmlformats.org/package/2006', OFF = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** The finished Word file: { name, type, bytes }. Unknown ids and missing details are refused. */
export function makeDocument(id, given = {}, day = '') {
  const doc = DOCUMENTS.find((d) => d.id === id);
  if (!doc) throw new Error('There is no such document');
  const data = Object.fromEntries(doc.fields.map((f) => [f, String(given[f] ?? '').trim().slice(0, 8000)]));
  const missing = doc.fields.filter((f) => !data[f]);
  if (missing.length) throw new Error(`Please fill in: ${missing.join(', ')}`);
  const body = [para(run('BBM LEGAL', '<w:b/><w:color w:val="8A6A12"/><w:spacing w:val="60"/><w:sz w:val="26"/>')),
    para(run(`083 762 7112   |   info@bbcmsummons.co.za${day ? `   |   ${day}` : ''}`, '<w:color w:val="5D6677"/><w:sz w:val="18"/>'), '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="8" w:color="C9A227"/></w:pBdr><w:spacing w:after="320"/>'),
    para(run(doc.title.replace(' (draft)', ''), '<w:color w:val="0F1F3D"/><w:sz w:val="44"/>'), '<w:spacing w:after="200"/>'), ...doc.build(data).map(block)].join('');
  return {
    name: `BBM-${doc.id}${day ? `-${day}` : ''}.docx`, title: doc.title, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: zip({
      '[Content_Types].xml': `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      '_rels/.rels': `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="r1" Type="${OFF}/officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/document.xml': `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1440" w:bottom="1300" w:left="1440" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    }),
  };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (u8) => { let c = ~0; for (const b of u8) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };

/** A Word file is a zip. These are tiny, so they are stored without compression. */
function zip(files) {
  const enc = new TextEncoder(), local = [], central = [];
  let at = 0;
  const head = (sig, size, fill) => { const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true); fill(v); return new Uint8Array(v.buffer); };
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, n.length, true); };
    local.push(head(0x04034b50, 30, (v) => common(v, 4)), n, data);
    central.push(head(0x02014b50, 46, (v) => { v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, at, true); }), n);
    at += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0), count = Object.keys(files).length;
  const parts = [...local, ...central, head(0x06054b50, 22, (v) => { v.setUint16(8, count, true); v.setUint16(10, count, true); v.setUint32(12, size, true); v.setUint32(16, at, true); })];
  const out = new Uint8Array(at + size + 22);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
