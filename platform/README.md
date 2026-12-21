# BBM Agents platform, server version (not installed)

The password-protected part of BBM Agents: enquiries, email, documents, tasks and the daily report, in one place. It is one Cloudflare Worker with one D1 database, separate from everything else on the account.

## What it does

| Agent | What it does on its own | What waits for a person |
|---|---|---|
| Booking | Confirms an open time asked for on the website or by email. The database refuses a second booking at the same time. | Possible conflicts, taken times, second bookings by one person |
| Email | Every five minutes it reads new mail. It offers open times, confirms bookings and sends one receipt a day. | Everything else, with a reply drafted by AI to check |
| Documents | Emails the checklist, client form, budget form or divorce guide to anyone who asks for it | Letters, engagement letters and authorities to act, made only inside the platform |
| Reminders | Emails clients the day before | Clients without an email address become a task |
| Report | Monday to Friday at 17:00: what came in, what is booked, what needs a person | |

It never gives legal advice or quotes fees. It ignores newsletters, bounces, other robots and forged senders, and sends one person at most five automatic replies a day. Someone who chose "I will contact you" is never contacted. Every automatic action has a switch under Settings.

WhatsApp: a website booking opens WhatsApp with the same details, and the desk opens WhatsApp with each reply written. Sending WhatsApp replies without a person needs the n8n workflows in this repository. Run either this platform or the n8n Reception workflow for bookings, not both: they keep separate diaries.

## Install

From this folder, signed in to the firm's Cloudflare account:

1. `npx wrangler d1 create bbm-agents`, then put the id it prints in `wrangler.jsonc` in place of `local`.
2. `npx wrangler d1 migrations apply bbm-agents --remote`
3. `npx wrangler deploy`, then check that `PLATFORM_URL` in `wrangler.jsonc` is the address it prints.
4. `npx wrangler secret put PLATFORM_PASSWORD` and type a password of 12 characters or more. Until then nobody can sign in.
5. `npx wrangler secret put MAIL_PASSWORD` and type the mailbox password of `MAIL_USER`. Until then no email is read or sent.

It reads one mailbox, enquiries@bbm.africa. At the mail host, forward bookings@bbm.africa and claims@bbm.africa to it: the agent sees which address was used. Then switch off the host's own automatic replies, so nobody gets two.

The first check only notes where the mailbox ends, so old email is never answered. To change the password, repeat step 4: everyone is signed out.

## Check

`npm test` in the folder above runs the rules against a pretend mail server and an in-memory database. The rules and documents are shared with `docs/platform/`. `public/enquiries.mjs`, `glass.css`, `glass.js`, `logo.svg`, `app.js` and `app.css` are copies of the files in `docs/`; a test fails if they differ.
