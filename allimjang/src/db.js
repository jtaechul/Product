// 데이터베이스 표 만들기와 설정 읽기·쓰기.

const TABLES = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kids (
     id INTEGER PRIMARY KEY AUTOINCREMENT, login_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     pw TEXT NOT NULL, grade INTEGER, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY, role TEXT NOT NULL, kid_id INTEGER,
     expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS auth_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL,
     ip_prefix TEXT NOT NULL, device TEXT NOT NULL, ok INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS auth_events_at ON auth_events (at)`,
  `CREATE TABLE IF NOT EXISTS tasks (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kid_id INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
     subject TEXT NOT NULL DEFAULT '', weekdays TEXT NOT NULL, proof TEXT NOT NULL, unit TEXT,
     base_start INTEGER, per_day INTEGER, last_no INTEGER, course_id TEXT, base_set_at TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tasks_kid ON tasks (kid_id)`,
  `CREATE TABLE IF NOT EXISTS skips (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kid_id INTEGER NOT NULL, task_id INTEGER, date TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS skips_once ON skips (kid_id, date, COALESCE(task_id, 0))`,
  `CREATE TABLE IF NOT EXISTS days (
     kid_id INTEGER NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', reported_at TEXT,
     PRIMARY KEY (kid_id, date))`,
  `CREATE TABLE IF NOT EXISTS day_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT, kid_id INTEGER NOT NULL, date TEXT NOT NULL, task_id INTEGER NOT NULL,
     kind TEXT NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL,
     no_from INTEGER, no_to INTEGER, link TEXT, sort INTEGER NOT NULL DEFAULT 0,
     done_at TEXT, done_by TEXT, note TEXT, photo_key TEXT, photo_until TEXT, watch_sec INTEGER)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS day_items_once ON day_items (kid_id, date, task_id)`,
  `CREATE INDEX IF NOT EXISTS day_items_task ON day_items (task_id)`,
  `CREATE TABLE IF NOT EXISTS mail_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, kind TEXT NOT NULL, kid_id INTEGER NOT NULL,
     sent_at TEXT NOT NULL, UNIQUE (date, kind, kid_id))`,
];

const DEFAULTS = {
  signup_open: '1', mail_done: '1', mail_evening: '1', mail_notstarted: '1',
  evening_hour: '19', notstarted_hour: '14',
};

// 헷갈리는 글자(0, 1, I, O)를 뺀 32자
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomCode(length) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b & 31];
  return out;
}

// 나중에 생긴 칸: day_items.watch_sec (EBS 강의를 보고 온 시간, 초).
// 예전에 만든 표에는 없을 수 있어, 없을 때만 덧붙인다(있던 줄은 그대로 남는다).
async function addMissingColumns(db) {
  const { results } = await db.prepare('PRAGMA table_info(day_items)').all();
  if (results.some((r) => r.name === 'watch_sec')) return;
  try {
    await db.prepare('ALTER TABLE day_items ADD COLUMN watch_sec INTEGER').run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message))) throw e; // 다른 요청이 먼저 붙였으면 넘어간다
  }
}

const ready = new WeakSet();

// 표와 처음 값들을 만든다. 여러 번 불러도 안전하고, 이미 있는 값은 건드리지 않는다.
export async function ensureSchema(env) {
  if (ready.has(env.DB)) return;
  const db = env.DB;
  const stmts = TABLES.map((sql) => db.prepare(sql));
  const seed = { ...DEFAULTS, setup_code: randomCode(10), family_code: randomCode(6) };
  for (const [key, value] of Object.entries(seed)) {
    // 부모 비밀번호가 이미 정해졌으면 설치 코드를 다시 만들지 않는다.
    if (key === 'setup_code') {
      stmts.push(db.prepare(
        `INSERT OR IGNORE INTO settings (key, value) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'parent_pw')`,
      ).bind(key, value));
    } else {
      stmts.push(db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(key, value));
    }
  }
  await db.batch(stmts);
  await addMissingColumns(db);
  ready.add(env.DB);
}

export async function getSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

export async function setSetting(env, key, value) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, String(value)).run();
}

export async function deleteSetting(env, key) {
  await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
}
