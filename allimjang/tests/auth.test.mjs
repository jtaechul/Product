import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './helpers/env.mjs';
import { ensureSchema } from '../src/schema.js';
import {
  hashPassword, verifyPassword, openSession, whoIs, closeSessions, closeCurrent, clearCookie,
  claimAttempt, passAttempt, releaseAttempt, logAttempt, ipPrefix, deviceLabel,
} from '../src/auth.js';

const T0 = new Date('2026-12-28T01:00:00Z');
const later = (ms) => new Date(T0.getTime() + ms);
const DAY = 86400000; const MIN = 60000;
const reqWith = (setCookie) => new Request('https://test.local/api/x', { headers: { Cookie: setCookie.split(';')[0] } });
// 가정 1·2번, 부모 1(대표)·2번은 1번 가정, 아이 1·2·7번은 1번 가정.
async function fresh() {
  const env = makeEnv(); await ensureSchema(env);
  const at = T0.toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO families (id, name, status, created_at) VALUES (1, '가람네', 'active', ?), (2, '나래네', 'paused', ?)").bind(at, at),
    env.DB.prepare("INSERT INTO parents (id, family_id, login_id, pw, is_owner, created_at) VALUES (1, 1, 'garam_mom', 'x', 1, ?), (2, 1, 'garam_dad', 'x', 0, ?)").bind(at, at),
  ]);
  return env;
}
const KID = { role: 'kid', familyId: 1 };
const PARENT = { role: 'parent', familyId: 1, parentId: 1 };
const FAMILY = { name: '가람네', status: 'active', lastUsed: '' };

test('같은 비밀번호도 해시는 매번 다르고, 둘 다 맞다고 확인된다', async () => {
  const a = await hashPassword('parent-pass-1'); const b = await hashPassword('parent-pass-1');
  assert.notEqual(a, b);
  assert.match(a, /^pbkdf2\$100000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.equal(await verifyPassword('parent-pass-1', a), true);
  assert.equal(await verifyPassword('parent-pass-1', b), true);
});

test('틀린 비밀번호와 깨진 저장값은 거짓이다', async () => {
  const h = await hashPassword('parent-pass-1');
  assert.equal(await verifyPassword('parent-pass-2', h), false);
  assert.equal(await verifyPassword('parent-pass-1', 'garbage'), false);
  assert.equal(await verifyPassword('parent-pass-1', ''), false);
  assert.equal(await verifyPassword('', h), false);
});

test('세션 쿠키로 누구인지 알 수 있고, 표에는 토큰 원문이 없다', async () => {
  const env = await fresh();
  const c = await openSession(env, { ...KID, kidId: 7 }, T0);
  assert.match(c, /^__Host-kid=[A-Za-z0-9_-]{40,}; /);
  for (const part of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) assert.ok(c.includes(part), part);
  assert.deepEqual(await whoIs(env, reqWith(c), 'kid', later(1000)), { familyId: 1, kidId: 7, family: FAMILY });
  const token = c.split(';')[0].split('=')[1];
  const { results } = await env.DB.prepare('SELECT * FROM sessions').all();
  assert.equal(results.length, 1);
  assert.ok(!JSON.stringify(results).includes(token));
});

test('아이 세션은 쓰지 않으면 90일 뒤 끝나고, 쓰면 이어진다', async () => {
  const env = await fresh();
  const idle = await openSession(env, { ...KID, kidId: 1 }, T0);
  assert.equal(await whoIs(env, reqWith(idle), 'kid', later(91 * DAY)), null);
  const used = await openSession(env, { ...KID, kidId: 2 }, T0);
  assert.deepEqual(await whoIs(env, reqWith(used), 'kid', later(40 * DAY)), { familyId: 1, kidId: 2, family: FAMILY });
  assert.deepEqual(await whoIs(env, reqWith(used), 'kid', later(120 * DAY)), { familyId: 1, kidId: 2, family: FAMILY });
});

test('부모 세션은 30일 뒤 끝나고 연장되지 않는다', async () => {
  const env = await fresh();
  const c = await openSession(env, PARENT, T0);
  assert.match(c, /^__Host-parent=/);
  assert.deepEqual(await whoIs(env, reqWith(c), 'parent', later(29 * DAY)), { familyId: 1, parentId: 1, loginId: 'garam_mom', isOwner: true, mustChange: false, family: FAMILY });
  assert.equal(await whoIs(env, reqWith(c), 'parent', later(31 * DAY)), null);
});

test('관리자 세션은 7일 뒤 끝나고, 부모·아이 쿠키로는 관리자가 될 수 없다', async () => {
  const env = await fresh();
  const c = await openSession(env, { role: 'admin' }, T0);
  assert.match(c, /^__Host-admin=/);
  assert.deepEqual(await whoIs(env, reqWith(c), 'admin', later(6 * DAY)), {});
  assert.equal(await whoIs(env, reqWith(c), 'admin', later(8 * DAY)), null);
  for (const other of [await openSession(env, PARENT, T0), await openSession(env, { ...KID, kidId: 1 }, T0)]) {
    assert.equal(await whoIs(env, reqWith(other.replace(/__Host-\w+/, '__Host-admin')), 'admin', T0), null);
  }
  assert.equal(await whoIs(env, reqWith(c.replace('__Host-admin', '__Host-parent')), 'parent', T0), null);
});

test('부모 계정이나 가정이 없어지면 로그인도 통하지 않는다', async () => {
  const env = await fresh();
  const mom = await openSession(env, PARENT, T0);
  const dad = await openSession(env, { ...PARENT, parentId: 2 }, T0);
  await env.DB.exec('DELETE FROM parents WHERE id = 2');
  assert.equal(await whoIs(env, reqWith(dad), 'parent', T0), null);
  assert.ok(await whoIs(env, reqWith(mom), 'parent', T0));
  await env.DB.exec('DELETE FROM families WHERE id = 1');
  assert.equal(await whoIs(env, reqWith(mom), 'parent', T0), null);
});

test('한 부모의 세션을 모두 닫아도 다른 부모의 로그인은 그대로다', async () => {
  const env = await fresh();
  const mom = await openSession(env, PARENT, T0);
  const dad = await openSession(env, { ...PARENT, parentId: 2 }, T0);
  await closeSessions(env, { role: 'parent', parentId: 2 });
  assert.equal(await whoIs(env, reqWith(dad), 'parent', T0), null);
  assert.ok(await whoIs(env, reqWith(mom), 'parent', T0));
});

test('아이 쿠키로는 부모가 될 수 없고, 쿠키 이름만 바꿔도 안 된다', async () => {
  const env = await fresh();
  const c = await openSession(env, { ...KID, kidId: 1 }, T0);
  assert.equal(await whoIs(env, reqWith(c), 'parent', T0), null);
  assert.equal(await whoIs(env, reqWith(c.replace('__Host-kid', '__Host-parent')), 'parent', T0), null);
  assert.equal(await whoIs(env, new Request('https://test.local/'), 'kid', T0), null);
  assert.equal(await whoIs(env, reqWith('__Host-kid=not-a-real-token; Path=/'), 'kid', T0), null);
});

test('세션을 닫으면 더는 통하지 않는다', async () => {
  const env = await fresh();
  const a = await openSession(env, { ...KID, kidId: 1 }, T0);
  const a2 = await openSession(env, { ...KID, kidId: 1 }, T0);
  const b = await openSession(env, { ...KID, kidId: 2 }, T0);
  await closeCurrent(env, reqWith(a), 'kid');
  assert.equal(await whoIs(env, reqWith(a), 'kid', T0), null);
  assert.deepEqual(await whoIs(env, reqWith(a2), 'kid', T0), { familyId: 1, kidId: 1, family: FAMILY });
  await closeSessions(env, { role: 'kid', kidId: 1 });
  assert.equal(await whoIs(env, reqWith(a2), 'kid', T0), null);
  assert.deepEqual(await whoIs(env, reqWith(b), 'kid', T0), { familyId: 1, kidId: 2, family: FAMILY });
  assert.match(clearCookie('kid'), /^__Host-kid=; .*Max-Age=0/);
});

test('같은 계정에서 10분 안에 5번 틀리면 막히고, 10분이 지나면 풀린다', async () => {
  const env = await fresh();
  const who = { kind: 'kid_login', subject: 'garam', ip: '203.0.113.9', device: 'test' };
  for (let i = 0; i < 5; i++) assert.ok(await claimAttempt(env, who, later(i * 1000)) > 0, `${i + 1}번째`);
  assert.equal(await claimAttempt(env, who, later(6000)), 0);
  assert.ok(await claimAttempt(env, { ...who, subject: 'narae' }, later(6000)) > 0);
  assert.ok(await claimAttempt(env, who, later(11 * MIN)) > 0);
});

test('성공으로 바꾼 자리와 없던 일로 한 자리는 실패 횟수에 들어가지 않는다', async () => {
  const env = await fresh();
  const who = { kind: 'kid_login', subject: 'garam', ip: '203.0.113.9', device: 'test' };
  for (let i = 0; i < 9; i++) {
    const id = await claimAttempt(env, who, T0);
    assert.ok(id > 0, `${i + 1}번째`);
    if (i % 2) await passAttempt(env, id); else await releaseAttempt(env, id);
  }
  const rows = (await env.DB.prepare('SELECT ok FROM auth_events').all()).results;
  assert.deepEqual(rows.map((r) => r.ok), [1, 1, 1, 1]);
});

test('같은 접속지에서 계정을 바꿔 가며 20번 틀려도 막힌다', async () => {
  const env = await fresh();
  for (let i = 0; i < 20; i++) await claimAttempt(env, { kind: 'kid_login', subject: 'u' + i, ip: '203.0.113.9', device: 'test' }, T0);
  assert.equal(await claimAttempt(env, { kind: 'kid_login', subject: 'fresh', ip: '203.0.113.200', device: 'test' }, later(1000)), 0);
  assert.ok(await claimAttempt(env, { kind: 'kid_login', subject: 'fresh', ip: '198.51.100.1', device: 'test' }, later(1000)) > 0);
});

test('접속 기록에는 주소의 앞부분만 남는다', async () => {
  assert.equal(ipPrefix('203.0.113.9'), '203.0.113');
  assert.equal(ipPrefix('2001:db8:85a3:8d3:1319:8a2e:370:7348'), '2001:db8:85a3:8d3');
  assert.equal(ipPrefix('weird'), 'unknown');
  const env = await fresh();
  await logAttempt(env, { kind: 'kid_login', subject: 'garam', ip: '203.0.113.9', device: 'test', ok: false }, T0);
  const row = await env.DB.prepare('SELECT * FROM auth_events').first();
  assert.equal(row.ip_prefix, '203.0.113');
  assert.ok(!JSON.stringify(row).includes('203.0.113.9'));
});

test('기기 이름은 짧은 낱말로 줄인다', () => {
  assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'), '아이폰');
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-T500) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'), '안드로이드');
  assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'), '윈도우 PC');
  assert.equal(deviceLabel(''), '알 수 없음');
});
