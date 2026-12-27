// 데이터베이스 표와 판 번호. 한 가정만 쓰던 때의 자료(1판)를 여러 가정 구조(2판)로 옮긴다.
import { randomCode } from './db.js';

export const VERSION = '2';

// 2판에 나중에 더한 표. 이미 쓰고 있는 앱에도 없으면 만든다.
// 배포하는 동안에는 앞의 코드와 새 코드가 잠깐 함께 돌므로, 표만 더할 때는 판 번호를 올리지 않는다.
const ADDED = [
  // EBS가 열렸는지 막혔는지의 횟수(door.js). 누구의 것인지는 남기지 않는다.
  `CREATE TABLE IF NOT EXISTS ebs_door (
     date TEXT NOT NULL, hidden INTEGER NOT NULL, device TEXT NOT NULL, result TEXT NOT NULL, n INTEGER NOT NULL,
     PRIMARY KEY (date, hidden, device, result))`,
  // 강의 뒤 퀴즈(quiz.js). sheet: 낸 문제, picks: 고른 답의 자리. 항목 번호는 바뀔 수 있어 쓰지 않는다.
  `CREATE TABLE IF NOT EXISTS quizzes (
     family_id INTEGER NOT NULL, kid_id INTEGER NOT NULL, date TEXT NOT NULL, task_id INTEGER NOT NULL, course TEXT NOT NULL, no_from INTEGER NOT NULL,
     sheet TEXT NOT NULL, picks TEXT NOT NULL DEFAULT '[]', made_at TEXT NOT NULL, done_at TEXT,
     PRIMARY KEY (kid_id, date, task_id, course, no_from))`,
];

// 가정의 자료를 담는 표에는 모두 가정 번호(family_id)가 있고, 빠뜨리면 저장되지 않는다(기본값 없음).
const TABLES = [
  ...ADDED,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`, // 앱 전체 설정(관리자)
  // status: pending(승인 대기) · active(사용 중) · paused(멈춤) · rejected(거절)
  `CREATE TABLE IF NOT EXISTS families (
     id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
     family_code TEXT UNIQUE, signup_open INTEGER NOT NULL DEFAULT 1,
     vacation_start TEXT NOT NULL DEFAULT '', vacation_end TEXT NOT NULL DEFAULT '',
     mail_to TEXT NOT NULL DEFAULT '[]', mail_done INTEGER NOT NULL DEFAULT 1, mail_evening INTEGER NOT NULL DEFAULT 1,
     mail_notstarted INTEGER NOT NULL DEFAULT 1, evening_hour INTEGER NOT NULL DEFAULT 19, notstarted_hour INTEGER NOT NULL DEFAULT 14,
     agreed_at TEXT, created_at TEXT NOT NULL, decided_at TEXT, last_used TEXT NOT NULL DEFAULT '',
     opened_on TEXT NOT NULL DEFAULT '', notstarted_on TEXT NOT NULL DEFAULT '', evening_on TEXT NOT NULL DEFAULT '')`,
  // login_id 가 비어 있는 부모는 1판에서 옮겨 온 대표 부모 하나뿐이다(처음 로그인할 때 정해진다).
  `CREATE TABLE IF NOT EXISTS parents (
     id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL, login_id TEXT UNIQUE, pw TEXT NOT NULL,
     is_owner INTEGER NOT NULL DEFAULT 0, must_change INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS parents_family ON parents (family_id)`,
  // 가정마다 살아 있는 초대 코드는 하나다(새로 만들면 앞의 것은 바뀐다).
  `CREATE TABLE IF NOT EXISTS invites (
     family_id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kids (
     id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL, login_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     pw TEXT NOT NULL, grade INTEGER, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS kids_family ON kids (family_id)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY, role TEXT NOT NULL, family_id INTEGER, parent_id INTEGER, kid_id INTEGER,
     expires_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  // family_id 가 비어 있으면 어느 가정의 것인지 모르는 시도(없는 아이디, 틀린 코드)이거나 관리자의 것이다.
  `CREATE TABLE IF NOT EXISTS auth_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER, at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL,
     ip_prefix TEXT NOT NULL, device TEXT NOT NULL, ok INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS auth_events_at ON auth_events (at)`,
  `CREATE TABLE IF NOT EXISTS tasks (
     id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL, kid_id INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
     subject TEXT NOT NULL DEFAULT '', weekdays TEXT NOT NULL, proof TEXT NOT NULL, unit TEXT,
     base_start INTEGER, per_day INTEGER, last_no INTEGER, course_id TEXT, base_set_at TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tasks_kid ON tasks (kid_id)`,
  `CREATE TABLE IF NOT EXISTS skips (
     id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL, kid_id INTEGER NOT NULL, task_id INTEGER, date TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS skips_once ON skips (kid_id, date, COALESCE(task_id, 0))`,
  `CREATE TABLE IF NOT EXISTS days (
     family_id INTEGER NOT NULL, kid_id INTEGER NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', reported_at TEXT,
     PRIMARY KEY (kid_id, date))`,
  `CREATE TABLE IF NOT EXISTS day_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL, kid_id INTEGER NOT NULL, date TEXT NOT NULL, task_id INTEGER NOT NULL,
     kind TEXT NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL,
     no_from INTEGER, no_to INTEGER, link TEXT, sort INTEGER NOT NULL DEFAULT 0,
     done_at TEXT, done_by TEXT, note TEXT, photo_key TEXT, photo_until TEXT, watch_sec INTEGER)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS day_items_once ON day_items (kid_id, date, task_id)`,
  `CREATE INDEX IF NOT EXISTS day_items_task ON day_items (task_id)`,
  // family_id 0 은 관리자에게 가는 메일. rcpt 는 받는 사람 수(하루 한도를 이것으로 센다).
  `CREATE TABLE IF NOT EXISTS mail_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, kind TEXT NOT NULL, family_id INTEGER NOT NULL, kid_id INTEGER NOT NULL,
     rcpt INTEGER NOT NULL DEFAULT 1, sent_at TEXT NOT NULL, UNIQUE (date, kind, family_id, kid_id))`,
];

// ───────── 1판 → 2판 ─────────
// 옛 표는 이름만 바꿔 보관용(backup_v1_*)으로 남기고, 새 표를 만들어 베껴 넣는다. 옛 색인은 이름이 겹치므로 먼저 지운다.
const TO_BACKUP = [
  'DROP INDEX IF EXISTS auth_events_at', 'DROP INDEX IF EXISTS tasks_kid', 'DROP INDEX IF EXISTS skips_once',
  'DROP INDEX IF EXISTS day_items_once', 'DROP INDEX IF EXISTS day_items_task',
  'ALTER TABLE settings RENAME TO backup_v1_settings', 'ALTER TABLE kids RENAME TO backup_v1_kids',
  'ALTER TABLE sessions RENAME TO backup_v1_sessions', 'ALTER TABLE auth_events RENAME TO backup_v1_auth_events',
  'ALTER TABLE tasks RENAME TO backup_v1_tasks', 'ALTER TABLE skips RENAME TO backup_v1_skips',
  'ALTER TABLE days RENAME TO backup_v1_days', 'ALTER TABLE day_items RENAME TO backup_v1_day_items',
  'ALTER TABLE mail_log RENAME TO backup_v1_mail_log',
];

// 지금 가정은 1번 "우리 집"이 된다. 부모 비밀번호를 정한 적이 없으면(아무도 쓰지 않은 앱) 가정을 만들지 않는다.
const COPY = [
  `INSERT INTO families (id, name, status, family_code, signup_open, vacation_start, vacation_end, mail_to, mail_done, mail_evening, mail_notstarted,
                         evening_hour, notstarted_hour, created_at, decided_at)
   SELECT 1, '우리 집', 'active', MAX(CASE key WHEN 'family_code' THEN value END),
          CAST(COALESCE(MAX(CASE key WHEN 'signup_open' THEN value END), '1') AS INTEGER),
          COALESCE(MAX(CASE key WHEN 'vacation_start' THEN value END), ''), COALESCE(MAX(CASE key WHEN 'vacation_end' THEN value END), ''),
          COALESCE(MAX(CASE key WHEN 'mail_to' THEN value END), '[]'),
          CAST(COALESCE(MAX(CASE key WHEN 'mail_done' THEN value END), '1') AS INTEGER),
          CAST(COALESCE(MAX(CASE key WHEN 'mail_evening' THEN value END), '1') AS INTEGER),
          CAST(COALESCE(MAX(CASE key WHEN 'mail_notstarted' THEN value END), '1') AS INTEGER),
          CAST(COALESCE(MAX(CASE key WHEN 'evening_hour' THEN value END), '19') AS INTEGER),
          CAST(COALESCE(MAX(CASE key WHEN 'notstarted_hour' THEN value END), '14') AS INTEGER),
          strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     FROM backup_v1_settings HAVING MAX(CASE key WHEN 'parent_pw' THEN value END) IS NOT NULL`,
  `INSERT INTO parents (family_id, login_id, pw, is_owner, created_at)
   SELECT 1, NULL, value, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM backup_v1_settings WHERE key = 'parent_pw'`,
  `INSERT INTO settings (key, value) SELECT key, value FROM backup_v1_settings WHERE key IN ('app_origin', 'cron_last_run')`,
  `INSERT INTO kids (id, family_id, login_id, name, pw, grade, created_at) SELECT id, 1, login_id, name, pw, grade, created_at FROM backup_v1_kids`,
  // 아이의 로그인만 이어진다. 부모는 아이디를 정해야 하므로 다시 로그인한다.
  `INSERT INTO sessions (token_hash, role, family_id, kid_id, expires_at, created_at)
   SELECT token_hash, role, 1, kid_id, expires_at, created_at FROM backup_v1_sessions WHERE role = 'kid'`,
  `INSERT INTO auth_events (id, family_id, at, kind, subject, ip_prefix, device, ok) SELECT id, 1, at, kind, subject, ip_prefix, device, ok FROM backup_v1_auth_events`,
  `INSERT INTO tasks (id, family_id, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
   SELECT id, 1, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at FROM backup_v1_tasks`,
  `INSERT INTO skips (id, family_id, kid_id, task_id, date) SELECT id, 1, kid_id, task_id, date FROM backup_v1_skips`,
  `INSERT INTO days (family_id, kid_id, date, status, reported_at) SELECT 1, kid_id, date, status, reported_at FROM backup_v1_days`,
  `INSERT INTO day_items (id, family_id, kid_id, date, task_id, kind, title, subject, proof, no_from, no_to, link, sort, done_at, done_by, note, photo_key, photo_until, watch_sec)
   SELECT id, 1, kid_id, date, task_id, kind, title, subject, proof, no_from, no_to, link, sort, done_at, done_by, note, photo_key, photo_until, watch_sec FROM backup_v1_day_items`,
  `INSERT INTO mail_log (id, date, kind, family_id, kid_id, sent_at) SELECT id, date, kind, 1, kid_id, sent_at FROM backup_v1_mail_log`,
  `INSERT INTO settings (key, value) VALUES ('backup_since', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
];

const DROP_BACKUP = [
  'DROP TABLE IF EXISTS backup_v1_settings', 'DROP TABLE IF EXISTS backup_v1_kids', 'DROP TABLE IF EXISTS backup_v1_sessions',
  'DROP TABLE IF EXISTS backup_v1_auth_events', 'DROP TABLE IF EXISTS backup_v1_tasks', 'DROP TABLE IF EXISTS backup_v1_skips',
  'DROP TABLE IF EXISTS backup_v1_days', 'DROP TABLE IF EXISTS backup_v1_day_items', 'DROP TABLE IF EXISTS backup_v1_mail_log',
  "DELETE FROM settings WHERE key = 'backup_since'",
];

const messageOf = (e) => String((e && e.message) || e);
const all = (db, list) => list.map((sql) => db.prepare(sql));

// 앱 전체 설정의 처음 값. 관리자 설치 코드는 여기서 한 번만 만들고, 관리자 비밀번호를 정하면 지운다.
function seeds(db) {
  const first = { schema_version: VERSION, apply_open: '1', max_families: '12', admin_setup_code: randomCode(10) };
  return Object.entries(first).map(([key, value]) => db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(key, value));
}

// 표가 없으면 null, 판 번호가 없는 1판이면 '1'.
async function versionOf(db) {
  try {
    return (await db.prepare("SELECT value FROM settings WHERE key = 'schema_version'").first('value')) || '1';
  } catch (e) {
    if (/no such table/i.test(messageOf(e))) return null;
    throw e;
  }
}

// 1판에서 나중에 생긴 칸(day_items.watch_sec). 더 예전에 만든 표에는 없을 수 있어 먼저 붙인다.
async function addWatchSec(db) {
  const { results } = await db.prepare('PRAGMA table_info(day_items)').all();
  if (results.some((r) => r.name === 'watch_sec')) return;
  try {
    await db.prepare('ALTER TABLE day_items ADD COLUMN watch_sec INTEGER').run();
  } catch (e) {
    if (!/duplicate column/i.test(messageOf(e))) throw e; // 다른 요청이 먼저 붙였으면 넘어간다
  }
}

// 한 묶음으로 실행하므로 중간에 실패하면 아무것도 바뀌지 않는다. 다른 요청이 먼저 옮겼으면 그대로 쓴다.
async function migrate(db) {
  await addWatchSec(db);
  try {
    await db.batch([...all(db, TO_BACKUP), ...all(db, TABLES), ...all(db, COPY), ...seeds(db)]);
  } catch (e) {
    if ((await versionOf(db)) !== VERSION) throw e;
  }
}

const ready = new WeakSet();

// 표와 처음 값들을 준비한다. 여러 번 불러도 안전하고, 이미 있는 값은 건드리지 않는다.
export async function ensureSchema(env) {
  if (ready.has(env.DB)) return;
  const version = await versionOf(env.DB);
  if (version === null) await env.DB.batch([...all(env.DB, TABLES), ...seeds(env.DB)]);
  else if (version === '1') await migrate(env.DB); // 이 코드보다 새 판의 자료를 만나도 옮기려 들지 않는다
  else await env.DB.batch(all(env.DB, ADDED));
  ready.add(env.DB);
}

// 옮기기 전 자료를 담아 둔 보관용 표를 지우는 문장들(옮긴 지 30일이 지났거나, 그 가정이나 아이를 지울 때).
// 계정을 지우는 문장과 한 묶음으로 돌려야 계정만 지워지고 사본이 남는 일이 없다.
export const backupDrops = (env) => all(env.DB, DROP_BACKUP);
