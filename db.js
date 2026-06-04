// Database setup and helpers (SQLite via better-sqlite3).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'attendance.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS config (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS people (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    active     INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- A row here means: this person was present on this date.
  -- No row = absent. Toggling present inserts/deletes the row.
  CREATE TABLE IF NOT EXISTS attendance (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    person_id  INTEGER NOT NULL,
    date       TEXT NOT NULL,
    marked_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE(person_id, date),
    FOREIGN KEY(person_id) REFERENCES people(id) ON DELETE CASCADE
  );
`);

const getConfigStmt = db.prepare('SELECT value FROM config WHERE key = ?');
const setConfigStmt = db.prepare(
  'INSERT INTO config (key, value) VALUES (?, ?) ' +
  'ON CONFLICT(key) DO UPDATE SET value = excluded.value'
);

function getConfig(key) {
  const row = getConfigStmt.get(key);
  return row ? row.value : null;
}

function setConfig(key, value) {
  setConfigStmt.run(key, value);
}

// A stable secret for signing session cookies, generated once and persisted
// so that logins survive server restarts.
function getSessionSecret() {
  let secret = getConfig('session_secret');
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    setConfig('session_secret', secret);
  }
  return secret;
}

module.exports = { db, getConfig, setConfig, getSessionSecret };
