import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call } from './helpers/env.mjs';
import { getSettings, setSetting } from '../src/db.js';
import { ensureSchema } from '../src/schema.js';

test('표 만들기는 두 번 불러도 같고, 관리자 설치 코드를 한 번만 만든다', async () => {
  const env = makeEnv();
  await ensureSchema(env);
  const a = await getSettings(env);
  const again = makeEnv(); again.DB = env.DB.reopen(); // 워커가 새로 떠서 같은 자료를 여는 경우
  await ensureSchema(again);
  assert.deepEqual(await getSettings(env), a);
  assert.match(a.admin_setup_code, /^[2-9A-HJ-NP-Z]{10}$/);
  assert.deepEqual(Object.keys(a).sort(), ['admin_setup_code', 'apply_open', 'max_families', 'schema_version']);
  assert.equal(a.apply_open, '1');
  assert.equal(a.max_families, '12');
});

test('설치마다 코드가 다르다', async () => {
  const e1 = makeEnv(); const e2 = makeEnv();
  await ensureSchema(e1); await ensureSchema(e2);
  assert.notEqual((await getSettings(e1)).admin_setup_code, (await getSettings(e2)).admin_setup_code);
});

test('새 가정의 알림 설정 처음 값', async () => {
  const env = makeEnv(); await ensureSchema(env);
  await env.DB.prepare("INSERT INTO families (name, status, created_at) VALUES ('가람네', 'pending', '2026-12-28')").run();
  const f = await env.DB.prepare('SELECT * FROM families').first();
  assert.deepEqual([f.mail_done, f.mail_evening, f.mail_notstarted, f.evening_hour, f.notstarted_hour, f.mail_to, f.signup_open, f.family_code], [1, 1, 1, 19, 14, '[]', 1, null]);
});

test('설정을 쓰면 덮어쓴다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  await setSetting(env, 'max_families', '20'); await setSetting(env, 'max_families', '21');
  assert.equal((await getSettings(env)).max_families, '21');
});

test('설계서의 표 열네 개가 모두 만들어지고, 가정의 자료를 담는 표는 가정 번호 없이는 저장되지 않는다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  assert.deepEqual(results.map((r) => r.name), ['auth_events', 'day_items', 'days', 'ebs_door', 'families', 'invites', 'kids', 'mail_log', 'parents', 'quizzes', 'sessions', 'settings', 'skips', 'tasks']);
  const strict = await env.DB.prepare(
    `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'family_id' AND c."notnull" = 1 AND c.dflt_value IS NULL ORDER BY m.name`,
  ).all();
  assert.deepEqual(strict.results.map((r) => r.name), ['day_items', 'days', 'kids', 'mail_log', 'parents', 'quizzes', 'skips', 'tasks']);
});

test('API를 처음 부르면 표가 저절로 만들어진다', async () => {
  const env = makeEnv();
  await call(env, 'GET', '/api/admin/state');
  assert.match((await getSettings(env)).admin_setup_code, /^[2-9A-HJ-NP-Z]{10}$/);
});
