import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call } from './helpers/env.mjs';
import { ensureSchema, getSettings, setSetting } from '../src/db.js';

test('표 만들기는 두 번 불러도 같고, 코드 두 개를 한 번만 만든다', async () => {
  const env = makeEnv();
  await ensureSchema(env);
  const a = await getSettings(env);
  await ensureSchema(env);
  const b = await getSettings(env);
  assert.match(a.family_code, /^[2-9A-HJ-NP-Z]{6}$/);
  assert.match(a.setup_code, /^[2-9A-HJ-NP-Z]{10}$/);
  assert.equal(a.family_code, b.family_code);
  assert.equal(a.setup_code, b.setup_code);
  assert.equal(a.signup_open, '1');
});

test('설치마다 코드가 다르다', async () => {
  const e1 = makeEnv(); const e2 = makeEnv();
  await ensureSchema(e1); await ensureSchema(e2);
  assert.notEqual((await getSettings(e1)).setup_code, (await getSettings(e2)).setup_code);
});

test('알림 설정의 기본값이 들어 있다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  const s = await getSettings(env);
  assert.equal(s.mail_done, '1'); assert.equal(s.mail_evening, '1'); assert.equal(s.mail_notstarted, '1');
  assert.equal(s.evening_hour, '19'); assert.equal(s.notstarted_hour, '14');
});

test('설정을 쓰면 덮어쓴다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  await setSetting(env, 'evening_hour', '20'); await setSetting(env, 'evening_hour', '21');
  assert.equal((await getSettings(env)).evening_hour, '21');
});

test('계획서의 표 아홉 개가 모두 만들어진다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  assert.deepEqual(results.map((r) => r.name), ['auth_events', 'day_items', 'days', 'kids', 'mail_log', 'sessions', 'settings', 'skips', 'tasks']);
});

test('API를 처음 부르면 표가 저절로 만들어진다', async () => {
  const env = makeEnv();
  await call(env, 'GET', '/api/health');
  assert.match((await getSettings(env)).family_code, /^[2-9A-HJ-NP-Z]{6}$/);
});
