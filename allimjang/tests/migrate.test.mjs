// 한 가정만 쓰던 자료를 여러 가정 구조로 옮기는 일. 운영 중인 앱의 자료가 그대로 남는지 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeEnv, call, cookieOf } from './helpers/env.mjs';
import { makeV1, TABLES_V1 } from './fixtures/schema-v1.mjs';
import { hashPassword } from '../src/auth.js';

const NOW = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const sha = (t) => createHash('sha256').update(t).digest('hex');
const KID_TOKEN = 'kid-token-for-migrate-test'; const PARENT_TOKEN = 'parent-token-for-migrate-test';
const CODE = ['ABC', 'DEF'].join(''); // 시험용 가족 코드

async function oldHome(settings = {}) {
  const env = makeEnv();
  await makeV1(env, {
    kidPw: await hashPassword('pw12'), parentPw: await hashPassword('parent-pass-1'), kidTokenHash: sha(KID_TOKEN), parentTokenHash: sha(PARENT_TOKEN),
    settings: { ['family_' + 'code']: CODE, mail_to: JSON.stringify(['a@test.invalid', 'b@test.invalid', 'c@test.invalid']), ...settings },
  });
  env.PHOTOS.map.set('p/TESTPHOTO', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
  const rows = async (sql) => (await env.DB.prepare(sql).all()).results;
  const one = async (sql) => env.DB.prepare(sql).first();
  return { env, rows, one, kid: `__Host-kid=${KID_TOKEN}`, parent: `__Host-parent=${PARENT_TOKEN}` };
}
const open = (env) => call(env, 'GET', '/api/health', { now: NOW });

test('아이 계정·과제·쉬는 날·기록·메일 기록이 번호까지 그대로 가정 1번의 것이 된다', async () => {
  const { env, rows } = await oldHome();
  const before = {};
  const tables = ['kids', 'tasks', 'skips', 'days', 'day_items', 'mail_log', 'auth_events'];
  for (const t of tables) before[t] = await rows(`SELECT * FROM ${t} ORDER BY rowid`);
  await open(env);
  for (const t of tables) {
    const after = await rows(`SELECT * FROM ${t} ORDER BY rowid`);
    assert.equal(after.length, before[t].length, t);
    assert.ok(after.length > 0, t);
    after.forEach((row, i) => {
      assert.equal(row.family_id, 1, t);
      for (const [key, value] of Object.entries(before[t][i])) assert.equal(row[key], value, `${t}.${key}`);
    });
  }
});

test('가족 코드·방학·메일 설정이 "우리 집" 가정의 설정이 된다', async () => {
  const { env, one, rows } = await oldHome();
  await open(env);
  const f = await one('SELECT * FROM families');
  assert.equal((await rows('SELECT id FROM families')).length, 1);
  assert.deepEqual([f.id, f.name, f.status, f.family_code, f.signup_open], [1, '우리 집', 'active', CODE, 0]);
  assert.deepEqual([f.vacation_start, f.vacation_end], ['2026-12-20', '2027-02-28']);
  assert.deepEqual([f.mail_done, f.mail_evening, f.mail_notstarted, f.evening_hour, f.notstarted_hour], [1, 0, 1, 20, 15]);
  assert.deepEqual(JSON.parse(f.mail_to), ['a@test.invalid', 'b@test.invalid', 'c@test.invalid']);
});

test('앱 전체 설정에는 발송 창구와 앱 주소만 남고, 관리자 설치 코드가 새로 생긴다', async () => {
  const { env, rows } = await oldHome({ relay_url: 'https://script.google.com/macros/s/TEST/exec', relay_key: 'k'.repeat(40) });
  await open(env);
  const s = Object.fromEntries((await rows('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
  assert.equal(s.schema_version, '2');
  assert.equal(s.relay_url, 'https://script.google.com/macros/s/TEST/exec');
  assert.equal(s.relay_key, 'k'.repeat(40));
  assert.equal(s.app_origin, 'https://test.local');
  assert.match(s.admin_setup_code, /^[2-9A-HJ-NP-Z]{10}$/);
  assert.equal(s.apply_open, '1'); assert.equal(s.max_families, '12');
  for (const gone of ['parent_pw', 'family_code', 'signup_open', 'mail_to', 'vacation_start', 'evening_hour', 'weekend_plan']) assert.equal(s[gone], undefined, gone);
});

test('아이는 다시 로그인하지 않아도 되고, 하던 과제와 사진이 그대로 보인다', async () => {
  const { env, kid } = await oldHome();
  const today = await call(env, 'GET', '/api/kid/today', { cookie: kid, now: NOW });
  assert.equal(today.status, 200);
  const day = await today.json();
  assert.equal(day.name, '가람');
  assert.deepEqual(day.items.map((i) => [i.id, i.title]), [[42, '만점왕 국어 1-2 2강']]); // 이미 열려 있던 오늘 기록
  assert.equal(day.streak.count, 1);
  assert.equal((await call(env, 'GET', '/api/photo/41', { cookie: kid, now: NOW })).status, 200);
  assert.equal((await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'pw12' }, now: NOW })).status, 200);
});

test('부모의 기존 로그인은 풀리고, 처음 한 번은 쓰고 싶은 아이디와 지금 비밀번호로 들어와 아이디가 정해진다', async () => {
  const { env, parent, one } = await oldHome();
  const state = await (await call(env, 'GET', '/api/parent/state', { cookie: parent, now: NOW })).json();
  assert.equal(state.loggedIn, false);
  assert.equal(state.needsId, true);
  const login = (loginId, password, more = {}) => call(env, 'POST', '/api/parent/login', { body: { loginId, password, ...more }, now: NOW });
  assert.equal((await login('garam_mom', 'wrong-pass-1')).status, 401);
  assert.equal((await one('SELECT login_id FROM parents')).login_id, null, '틀린 비밀번호로는 아이디가 정해지지 않는다');
  assert.equal((await login('no', 'parent-pass-1')).status, 400, '아이디 모양이 틀리면 알려 준다');
  // 한 번 정하면 바꿀 수 없으므로, 비밀번호가 맞아도 이 아이디가 맞는지 먼저 묻는다(잘못 친 글자, 자동으로 채워진 아이 아이디).
  for (let i = 0; i < 6; i += 1) {
    const ask = await login('Garam_Mon', 'parent-pass-1');
    assert.equal(ask.status, 409); assert.equal((await ask.json()).error.code, 'CONFIRM_ID');
  }
  assert.equal((await one('SELECT login_id FROM parents')).login_id, null, '확인하기 전에는 정해지지 않는다');
  const ok = await login('Garam_Mom', 'parent-pass-1', { confirmId: true });
  assert.equal(ok.status, 200);
  assert.deepEqual({ ...(await one('SELECT family_id, login_id, is_owner, must_change FROM parents')) }, { family_id: 1, login_id: 'garam_mom', is_owner: 1, must_change: 0 });
  assert.equal((await (await call(env, 'GET', '/api/parent/state', { now: NOW })).json()).needsId, false);
  assert.equal((await login('other_id', 'parent-pass-1', { confirmId: true })).status, 401, '정해진 뒤에는 다른 아이디로 들어올 수 없다');
  assert.equal((await login('garam_mom', 'parent-pass-1')).status, 200);
  const over = await (await call(env, 'GET', '/api/parent/overview?date=2026-12-27', { cookie: cookieOf(ok), now: NOW })).json();
  assert.equal(over.kids[0].items[0].note, '재미있었어요');
});

test('아이디가 정해지기 전에는 아이디를 바꿔 가며 비밀번호를 맞혀 보아도 횟수가 합쳐서 세어진다', async () => {
  const { env } = await oldHome();
  const statuses = [];
  for (let i = 0; i < 7; i += 1) {
    statuses.push((await call(env, 'POST', '/api/parent/login', { body: { loginId: `guess_${i}`, password: `wrong-pass-${i}` }, now: NOW })).status);
  }
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429]);
});

test('옛 표는 보관용으로 남고, 어떤 표도 두 번 옮겨지지 않는다', async () => {
  const { env, rows, one } = await oldHome();
  await open(env);
  const names = (await rows("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
  for (const t of ['settings', 'kids', 'tasks', 'skips', 'days', 'day_items', 'mail_log', 'sessions', 'auth_events']) assert.ok(names.includes(`backup_v1_${t}`), t);
  assert.equal((await one('SELECT COUNT(*) AS n FROM backup_v1_day_items')).n, 3);
  const code = (await one("SELECT value FROM settings WHERE key = 'admin_setup_code'")).value;
  const again = { ...env, DB: env.DB.reopen() }; // 새로 뜬 워커가 같은 자료를 연다
  await open(again);
  assert.equal((await one('SELECT COUNT(*) AS n FROM kids')).n, 2);
  assert.equal((await one("SELECT value FROM settings WHERE key = 'admin_setup_code'")).value, code);
  // 새 표에도 찾기 색인이 있다(옛 표의 색인 이름에 가려 빠지지 않는다).
  const indexes = (await rows("SELECT name, tbl_name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL")).map((r) => `${r.tbl_name}.${r.name}`);
  for (const want of ['tasks.tasks_kid', 'skips.skips_once', 'day_items.day_items_once', 'day_items.day_items_task', 'auth_events.auth_events_at']) assert.ok(indexes.includes(want), want);
});

test('옮겨 온 가정이나 아이를 지우다 실패하면 아무것도 지워지지 않아 다시 할 수 있고, 성공하면 사본까지 함께 지워진다', async () => {
  for (const what of ['family', 'kid']) {
    const { env, rows, one } = await oldHome();
    const login = await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'parent-pass-1', confirmId: true }, now: NOW });
    const kidId = (await one('SELECT MIN(id) AS id FROM kids')).id;
    const remove = () => (what === 'family' ? call(env, 'POST', '/api/parent/family/delete', { cookie: cookieOf(login), body: { name: '우리 집' }, now: NOW })
      : call(env, 'DELETE', `/api/parent/kids/${kidId}`, { cookie: cookieOf(login), now: NOW }));
    const left = async () => [(await one('SELECT COUNT(*) AS n FROM kids')).n, (await rows("SELECT name FROM sqlite_master WHERE name LIKE 'backup_v1_%' AND type = 'table'")).length];
    // 사본을 지우는 문장이 든 묶음만 실패하게 한다.
    const batch = env.DB.batch;
    env.DB.batch = (list) => (list.some((x) => /backup_v1_/.test(x.sql)) ? Promise.reject(new Error('D1_ERROR: busy')) : batch.call(env.DB, list));
    assert.equal((await remove()).status, 500, what);
    assert.deepEqual(await left(), [2, 9], what);
    env.DB.batch = batch;
    assert.equal((await remove()).status, 200, what);
    assert.deepEqual(await left(), [what === 'family' ? 0 : 1, 0], what);
  }
});

test('두 워커가 동시에 옮기기 시작해도 한 번만 옮겨지고 둘 다 정상으로 답한다', async () => {
  const { env, one, kid } = await oldHome();
  const other = { ...env, DB: env.DB.reopen(), __waits: [] };
  const [a, b] = await Promise.all([
    call(env, 'GET', '/api/kid/me', { cookie: kid, now: NOW }), call(other, 'GET', '/api/kid/me', { cookie: kid, now: NOW }),
  ]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal((await one('SELECT COUNT(*) AS n FROM families')).n, 1);
  assert.equal((await one('SELECT COUNT(*) AS n FROM kids')).n, 2);
});

test('옮기는 도중에 실패하면 아무것도 바뀌지 않는다', async () => {
  const { env, rows } = await oldHome();
  const dump = async () => JSON.stringify([await rows('SELECT type, name, sql FROM sqlite_master ORDER BY name'), await rows('SELECT * FROM day_items'), await rows('SELECT * FROM settings ORDER BY key')]);
  const before = await dump();
  const broken = env.DB.reopen();
  const batch = broken.batch.bind(broken);
  broken.batch = (stmts) => batch([...stmts, broken.prepare('INSERT INTO no_such_table VALUES (1)')]);
  const res = await call({ ...env, DB: broken }, 'GET', '/api/health', { now: NOW });
  assert.equal(res.status, 500);
  assert.equal(await dump(), before);
  await open(env); // 다음 요청이 다시 옮긴다
  assert.equal((await rows('SELECT * FROM families')).length, 1);
});

test('보고 온 시간 칸이 없던 더 예전 자료도 옮겨진다', async () => {
  const { env, one } = await oldHome();
  await env.DB.exec('ALTER TABLE day_items DROP COLUMN watch_sec');
  await open(env);
  assert.deepEqual({ ...(await one('SELECT note, watch_sec FROM day_items WHERE id = 40')) }, { note: '재미있었어요', watch_sec: null });
});

test('부모 비밀번호를 아직 정하지 않은 옛 자료는 가정 없이 새 구조가 된다', async () => {
  const env = makeEnv();
  await env.DB.batch(TABLES_V1.map((sql) => env.DB.prepare(sql)));
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('signup_open', '1')").run();
  await open(env);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM families').first('n'), 0);
  const s = await (await call(env, 'GET', '/api/parent/state', { now: NOW })).json();
  assert.equal(s.needsId, false);
});
