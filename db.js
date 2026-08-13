const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'funkzentrale.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kategorie TEXT NOT NULL,       -- business | van | first
  kennzeichen TEXT,
  invite_code TEXT UNIQUE,
  chat_id INTEGER,
  linked INTEGER DEFAULT 0,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kunde TEXT NOT NULL,
  kategorie TEXT NOT NULL,
  datum TEXT,                    -- YYYY-MM-DD
  zeit TEXT,                     -- HH:MM
  abholort TEXT,
  zielort TEXT,
  flug TEXT,
  hinweis TEXT,
  status TEXT DEFAULT 'offen',   -- offen | vergeben | storniert
  assigned_driver_id INTEGER,
  broadcast_at INTEGER,
  timeout_notified INTEGER DEFAULT 0,
  en_route_confirmed INTEGER DEFAULT 0,
  en_route_confirmed_at INTEGER,
  reminder_sent INTEGER DEFAULT 0,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS responses (
  order_id INTEGER NOT NULL,
  driver_id INTEGER NOT NULL,
  status TEXT NOT NULL,          -- angefragt | zugesagt | abgesagt | storniert
  requested_at INTEGER,
  responded_at INTEGER,
  PRIMARY KEY (order_id, driver_id)
);

CREATE TABLE IF NOT EXISTS broadcast_messages (
  order_id INTEGER NOT NULL,
  driver_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  PRIMARY KEY (order_id, driver_id)
);
`);

module.exports = db;
