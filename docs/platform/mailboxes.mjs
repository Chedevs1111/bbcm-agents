export const BOOKING_PAGE = 'https://chedevs1111.github.io/bbcm-website/booking.html';

/**
 * The firm's mailboxes: address, what it is for, and the reply the mail host sends by itself (its autoresponder).
 * The website uses the same three addresses (`mailbox` in bbcm-website/site.js).
 */
const NOTE = '\n\nThis is an automatic reply, not legal advice. Please leave out ID numbers and bank details until we have spoken. If anyone is in danger, call 10111 or 0800 428 428.\n\nBBM Legal\n083 762 7112';
export const MAILBOXES = {
  enquiries: ['enquiries@bbm.africa', 'Enquiries and forms', `Good day,\n\nThank you for contacting BBM Legal. We received your email and a person will reply.\n\nTo help us answer sooner, please reply with the names of both sides, who represents each of them, the court and case number if there is one, and what is in dispute.\n\nTo book a call, choose a time here: ${BOOKING_PAGE}${NOTE}`],
  bookings: ['bookings@bbm.africa', 'Bookings', `Good day,\n\nThank you. We received your booking request. Your time is not booked until we confirm it by email, WhatsApp or phone.\n\nPlease have the names of both sides and the case number ready, if there is one. To ask for another time, reply to this email or choose one here: ${BOOKING_PAGE}${NOTE}`],
  claims: ['claims@bbm.africa', 'Claims', `Good day,\n\nThank you. We received your email about a claim and a person will reply.\n\nPlease reply with the names of both sides, the claim or case number, the date it happened, and a short description. Attach the papers you already have.${NOTE}`],
};
/** Which mailbox an email was sent to: 'enquiries', 'bookings' or 'claims'. */
export const boxOf = (to) => Object.keys(MAILBOXES).find((k) => String(to ?? '').toLowerCase().includes(MAILBOXES[k][0])) ?? 'enquiries';
