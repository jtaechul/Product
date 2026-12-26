// 한 가정만 쓰던 때(2026-12-26 까지)의 표. 새 구조로 옮기는 시험에서만 쓴다. 고치지 않는다.
export const TABLES_V1 = [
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

// 옛 구조의 자료를 만든다: 부모 비밀번호, 아이 둘, 과제, 기록, 사진 이름, 로그인, 메일 기록.
export async function makeV1(env, { kidPw, parentPw, kidTokenHash, parentTokenHash, settings = {} }) {
  const db = env.DB;
  await db.batch(TABLES_V1.map((sql) => db.prepare(sql)));
  const put = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const all = {
    signup_open: '0', mail_done: '1', mail_evening: '0', mail_notstarted: '1', evening_hour: '20', notstarted_hour: '15',
    vacation_start: '2026-12-20', vacation_end: '2027-02-28', app_origin: 'https://test.local', weekend_plan: '1', cron_last_run: '2026-12-27T00:00:00.000Z',
    parent_pw: parentPw, ...settings,
  };
  for (const [key, value] of Object.entries(all)) if (value !== null) await put('INSERT INTO settings (key, value) VALUES (?, ?)', key, value);
  const at = '2026-12-24T01:00:00.000Z';
  await put('INSERT INTO kids (id, login_id, name, pw, grade, created_at) VALUES (3, ?, ?, ?, 1, ?)', 'garam', '가람', kidPw, at);
  await put('INSERT INTO kids (id, login_id, name, pw, grade, created_at) VALUES (5, ?, ?, ?, 5, ?)', 'narae', '나래', kidPw, at);
  const task = 'INSERT INTO tasks (id, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  await put(task, 15, 3, 'ebs', '만점왕 국어 1-2', '국어', '1,2,3,4,5,6,7', 'note', '강', 1, 1, 48, '100006226', at, 1, 1, at);
  await put(task, 16, 3, 'plain', '일기 쓰기', '국어', '1,2,3,4,5,6,7', 'photo', null, null, null, null, null, at, 1, 2, at);
  await put(task, 17, 5, 'progress', '수학 문제집', '수학', '1,2,3,4,5', 'check', '쪽', 12, 4, 30, null, at, 0, 1, at);
  await put('INSERT INTO skips (id, kid_id, task_id, date) VALUES (2, 3, NULL, ?)', '2026-12-31');
  await put("INSERT INTO days (kid_id, date, status, reported_at) VALUES (3, '2026-12-27', 'reported', '2026-12-27T08:00:00.000Z')");
  await put("INSERT INTO days (kid_id, date, status) VALUES (3, '2026-12-28', 'open')");
  const item = 'INSERT INTO day_items (id, kid_id, date, task_id, kind, title, subject, proof, no_from, no_to, link, sort, done_at, done_by, note, photo_key, photo_until, watch_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  await put(item, 40, 3, '2026-12-27', 15, 'ebs', '만점왕 국어 1-2 1강', '국어', 'note', 1, 1, null, 1, '2026-12-27T07:00:00.000Z', 'kid', '재미있었어요', null, null, 900);
  await put(item, 41, 3, '2026-12-27', 16, 'plain', '일기 쓰기', '국어', 'photo', null, null, null, 2, '2026-12-27T07:30:00.000Z', 'kid', null, 'p/TESTPHOTO', '2027-01-03T07:30:00.000Z', null);
  await put(item, 42, 3, '2026-12-28', 15, 'ebs', '만점왕 국어 1-2 2강', '국어', 'note', 2, 2, null, 1, null, null, null, null, null, null);
  await put("INSERT INTO mail_log (date, kind, kid_id, sent_at) VALUES ('2026-12-28', 'done', 3, ?)", at);
  await put("INSERT INTO auth_events (at, kind, subject, ip_prefix, device, ok) VALUES ('2026-12-27T01:00:00.000Z', 'kid_login', 'garam', '203.0.113', '아이폰', 1)");
  const session = 'INSERT INTO sessions (token_hash, role, kid_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)';
  await put(session, kidTokenHash, 'kid', 3, '2027-03-20T00:00:00.000Z', at);
  await put(session, parentTokenHash, 'parent', null, '2027-01-20T00:00:00.000Z', at);
}
