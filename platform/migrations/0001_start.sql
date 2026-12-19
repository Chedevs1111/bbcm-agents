CREATE TABLE enquiries (
  id TEXT PRIMARY KEY, ref TEXT, source TEXT NOT NULL, received TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'New',
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '',
  other TEXT NOT NULL DEFAULT '', time TEXT NOT NULL DEFAULT '', safe TEXT NOT NULL DEFAULT '', slot TEXT NOT NULL DEFAULT '',
  how TEXT NOT NULL DEFAULT '', follow TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', reminded INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX enquiries_ref ON enquiries (ref) WHERE ref <> '';
-- The database itself refuses a second confirmed consultation at the same time.
CREATE UNIQUE INDEX one_consultation_per_time ON enquiries (slot) WHERE slot <> '' AND status = 'Consultation booked';
CREATE TABLE messages (
  id TEXT PRIMARY KEY, uid TEXT, at TEXT NOT NULL, direction TEXT NOT NULL, address TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', intent TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
  draft TEXT NOT NULL DEFAULT '', urgent INTEGER NOT NULL DEFAULT 0, message_id TEXT NOT NULL DEFAULT '', offer TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX messages_uid ON messages (uid) WHERE uid IS NOT NULL;
CREATE INDEX messages_address ON messages (address, at);
CREATE TABLE tasks (id TEXT PRIMARY KEY, created TEXT NOT NULL, title TEXT NOT NULL, due TEXT NOT NULL DEFAULT '', done TEXT NOT NULL DEFAULT '', enquiry TEXT NOT NULL DEFAULT '');
CREATE TABLE reports (day TEXT PRIMARY KEY, body TEXT NOT NULL, emailed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE hits (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX hits_key ON hits (key, at);
INSERT INTO settings (key, value) VALUES
  ('times', '09:00, 11:00, 14:00'),
  ('closed', '2026-12-21, 2026-12-22, 2026-12-23, 2026-12-24, 2026-12-28, 2026-12-29, 2026-12-30, 2026-12-31'),
  ('auto_confirm', 'Yes'), ('auto_reply', 'Yes'), ('auto_documents', 'Yes'), ('auto_reminders', 'Yes'),
  ('report_time', '17:00'), ('report_to', 'info@bbcmsummons.co.za');
