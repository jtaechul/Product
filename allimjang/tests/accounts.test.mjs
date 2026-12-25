import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, cookieOf, setupParent, signupKid } from './helpers/env.mjs';
import { ensureSchema, getSettings, setSetting } from '../src/db.js';

const T0 = new Date('2026-12-28T01:00:00Z');
const MIN = 60000;
async function fresh() { const env = makeEnv(); await ensureSchema(env); return env; }

test('처음에는 설치가 필요하다고 답한다', async () => {
  const env = await fresh();
  assert.deepEqual(await (await call(env, 'GET', '/api/parent/state')).json(), { needsSetup: true, loggedIn: false });
});

test('설치 코드가 맞아야 부모 비밀번호를 정할 수 있고, 한 번만 된다', async () => {
  const env = await fresh();
  const { setup_code } = await getSettings(env);
  const wrong = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: 'WRONGCODE1', password: 'parent-pass-1' } });
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).error.code, 'SETUP_CODE');
  const short = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: setup_code, password: 'short' } });
  assert.equal(short.status, 400);
  const ok = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: setup_code, password: 'parent-pass-1' } });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Set-Cookie'), /^__Host-parent=/);
  const again = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: setup_code, password: 'parent-pass-2' } });
  assert.equal(again.status, 409);
  const s = await getSettings(env);
  assert.equal(s.setup_code, undefined); // 쓰고 나면 지운다
  assert.ok(!s.parent_pw.includes('parent-pass-1')); // 비밀번호 원문은 저장하지 않는다
  assert.deepEqual(await (await call(env, 'GET', '/api/parent/state', { cookie: cookieOf(ok) })).json(), { needsSetup: false, loggedIn: true });
});

test('설치 코드는 소문자나 앞뒤 공백이 있어도 받는다', async () => {
  const env = await fresh();
  const { setup_code } = await getSettings(env);
  const r = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: ' ' + setup_code.toLowerCase() + ' ', password: 'parent-pass-1' } });
  assert.equal(r.status, 200);
});

test('부모 로그인과 로그아웃', async () => {
  const env = await fresh();
  await setupParent(env);
  const bad = await call(env, 'POST', '/api/parent/login', { body: { password: 'wrong-pass-1' } });
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).error.code, 'LOGIN_FAILED');
  const ok = await call(env, 'POST', '/api/parent/login', { body: { password: 'parent-pass-1' } });
  assert.equal(ok.status, 200);
  const cookie = cookieOf(ok);
  assert.equal((await (await call(env, 'GET', '/api/parent/state', { cookie })).json()).loggedIn, true);
  const out = await call(env, 'POST', '/api/parent/logout', { cookie });
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await (await call(env, 'GET', '/api/parent/state', { cookie })).json()).loggedIn, false);
});

test('가족 코드가 맞고 가입 받기가 켜져 있어야 가입된다', async () => {
  const env = await fresh();
  const { family_code } = await getSettings(env);
  const body = { loginId: 'garam', password: 'pw12', name: '가람', familyCode: family_code };
  const wrong = await call(env, 'POST', '/api/kid/signup', { body: { ...body, familyCode: 'AAAAAA' } });
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).error.code, 'FAMILY_CODE');
  await setSetting(env, 'signup_open', '0');
  const closed = await call(env, 'POST', '/api/kid/signup', { body });
  assert.equal(closed.status, 403);
  assert.equal((await closed.json()).error.code, 'SIGNUP_CLOSED');
  await setSetting(env, 'signup_open', '1');
  const ok = await call(env, 'POST', '/api/kid/signup', { body });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Set-Cookie'), /^__Host-kid=/);
  const me = await call(env, 'GET', '/api/kid/me', { cookie: cookieOf(ok) });
  assert.deepEqual(await me.json(), { name: '가람', grade: null });
  const row = await env.DB.prepare('SELECT * FROM kids').first();
  assert.ok(!JSON.stringify(row).includes('pw12'));
});

test('가입 입력 검증: 아이디 모양, 비밀번호 길이, 이름 길이', async () => {
  const env = await fresh();
  const { family_code } = await getSettings(env);
  const base = { loginId: 'garam', password: 'pw12', name: '가람', familyCode: family_code };
  for (const patch of [{ loginId: 'ab' }, { loginId: 'has space' }, { loginId: '한글아이디' }, { loginId: 'a'.repeat(21) },
    { password: '123' }, { password: 'x'.repeat(73) }, { name: '' }, { name: '가'.repeat(21) }, { name: 123 }, { loginId: null }]) {
    const r = await call(env, 'POST', '/api/kid/signup', { body: { ...base, ...patch } });
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.equal((await r.json()).error.code, 'BAD_INPUT');
  }
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM kids').first()).n, 0);
});

test('같은 아이디(대소문자 무시)는 두 번 가입할 수 없다', async () => {
  const env = await fresh();
  const { family_code } = await getSettings(env);
  await signupKid(env, { loginId: 'garam', name: '가람' });
  const r = await call(env, 'POST', '/api/kid/signup', { body: { loginId: 'GaRam', password: 'pw34', name: '나래', familyCode: family_code } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.code, 'ID_TAKEN');
});

test('아이는 여섯 명까지만 가입할 수 있다', async () => {
  const env = await fresh();
  const { family_code } = await getSettings(env);
  for (let i = 0; i < 6; i++) await signupKid(env, { loginId: 'kid' + i, name: '아이' + i });
  const r = await call(env, 'POST', '/api/kid/signup', { body: { loginId: 'kid6', password: 'pw12', name: '아이6', familyCode: family_code } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.code, 'KIDS_FULL');
});

test('아이 로그인은 대소문자를 가리지 않고, 로그아웃하면 끝난다', async () => {
  const env = await fresh();
  await signupKid(env, { loginId: 'garam', name: '가람' });
  const ok = await call(env, 'POST', '/api/kid/login', { body: { loginId: 'Garam', password: 'pw12' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { name: '가람', grade: null });
  const cookie = cookieOf(ok);
  await call(env, 'POST', '/api/kid/logout', { cookie });
  const me = await call(env, 'GET', '/api/kid/me', { cookie });
  assert.equal(me.status, 401);
  assert.equal((await me.json()).error.code, 'LOGIN_REQUIRED');
});

test('로그인 실패 안내는 아이디가 없든 비밀번호가 틀리든 같다', async () => {
  const env = await fresh();
  await signupKid(env, { loginId: 'garam', name: '가람' });
  const a = await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'wrong' } });
  const b = await call(env, 'POST', '/api/kid/login', { body: { loginId: 'nobody', password: 'wrong' } });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.deepEqual(await a.json(), await b.json());
});

test('5번 틀리면 맞는 비밀번호도 10분 동안 막힌다', async () => {
  const env = await fresh();
  await signupKid(env, { loginId: 'garam', name: '가람' });
  for (let i = 0; i < 5; i++) {
    const r = await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'wrong' }, now: new Date(T0.getTime() + i * 1000) });
    assert.equal(r.status, 401);
  }
  const blocked = await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'pw12' }, now: new Date(T0.getTime() + 10000) });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error.code, 'TOO_MANY');
  const later = await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'pw12' }, now: new Date(T0.getTime() + 11 * MIN) });
  assert.equal(later.status, 200);
});

test('부모 비밀번호도 5번 틀리면 10분 동안 막힌다', async () => {
  const env = await fresh();
  await setupParent(env);
  for (let i = 0; i < 5; i++) await call(env, 'POST', '/api/parent/login', { body: { password: 'wrong-pass-' + i }, now: new Date(T0.getTime() + i * 1000) });
  const blocked = await call(env, 'POST', '/api/parent/login', { body: { password: 'parent-pass-1' }, now: new Date(T0.getTime() + 10000) });
  assert.equal(blocked.status, 429);
});

test('아이 쿠키로 부모 API를 부르면 로그인하지 않은 것으로 본다', async () => {
  const env = await fresh();
  await setupParent(env);
  const kid = await signupKid(env, { loginId: 'garam', name: '가람' });
  const s = await call(env, 'GET', '/api/parent/state', { cookie: kid });
  assert.equal((await s.json()).loggedIn, false);
  const forged = await call(env, 'GET', '/api/parent/state', { cookie: kid.replace('__Host-kid', '__Host-parent') });
  assert.equal((await forged.json()).loggedIn, false);
});

test('가입·로그인의 성공과 실패가 접속 기록에 남는다', async () => {
  const env = await fresh();
  await signupKid(env, { loginId: 'garam', name: '가람' });
  await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'wrong' }, headers: { 'CF-Connecting-IP': '203.0.113.9' } });
  const { results } = await env.DB.prepare('SELECT kind, subject, ip_prefix, ok FROM auth_events ORDER BY id').all();
  assert.deepEqual(results.map((r) => [r.kind, r.subject, r.ok]), [['signup', 'garam', 1], ['kid_login', 'garam', 0]]);
  assert.equal(results[1].ip_prefix, '203.0.113');
});

test('아이는 학년을 한 번만 넣을 수 있고 1~6만 된다', async () => {
  const env = await fresh();
  const cookie = await signupKid(env, { loginId: 'garam', name: '가람' });
  for (const grade of [0, 7, '5', 2.5, null]) {
    const bad = await call(env, 'POST', '/api/kid/grade', { cookie, body: { grade } });
    assert.equal(bad.status, 400, String(grade));
  }
  const ok = await call(env, 'POST', '/api/kid/grade', { cookie, body: { grade: 5 } });
  assert.equal(ok.status, 200);
  assert.deepEqual(await (await call(env, 'GET', '/api/kid/me', { cookie })).json(), { name: '가람', grade: 5 });
  const again = await call(env, 'POST', '/api/kid/grade', { cookie, body: { grade: 6 } });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, 'GRADE_SET');
  assert.equal((await call(env, 'POST', '/api/kid/grade', { body: { grade: 5 } })).status, 401);
});

// 한꺼번에 보낸 요청도 잠금에 걸려야 한다(기록이 쌓이기 전에 도착한 요청이 모두 통과하면 안 된다).
const statusCount = (list) => list.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});

test('아이 비밀번호를 한꺼번에 여러 개 넣어 봐도 5번까지만 받아 준다', async () => {
  const env = await fresh();
  await setupParent(env);
  await signupKid(env);
  const tries = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'no' + i }, now: T0 })));
  assert.deepEqual(statusCount(tries), { 401: 5, 429: 25 });
});

test('부모 비밀번호를 한꺼번에 여러 개 넣으면 그 안의 맞는 비밀번호도 받지 않는다', async () => {
  const env = await fresh();
  await setupParent(env);
  const guesses = Array.from({ length: 29 }, (_, i) => 'wrong-pass-' + i).concat('parent-pass-1');
  const tries = await Promise.all(guesses.map((password) => call(env, 'POST', '/api/parent/login', { body: { password }, now: T0 })));
  assert.deepEqual(statusCount(tries), { 401: 5, 429: 25 });
});

test('가족 코드와 설치 코드도 한꺼번에 넣어 보는 것을 5번까지만 받아 준다', async () => {
  const env = await fresh();
  const setups = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    call(env, 'POST', '/api/parent/setup', { body: { setupCode: 'WRONGCODE' + (i % 10), password: 'parent-pass-1' }, now: T0 })));
  assert.deepEqual(statusCount(setups), { 403: 5, 429: 7 });
  const env2 = await fresh();
  await setupParent(env2);
  const signups = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    call(env2, 'POST', '/api/kid/signup', { body: { loginId: 'kid' + i, name: '아이', password: 'pw12', familyCode: 'ZZZZZ' + (i % 10) }, now: T0 })));
  assert.deepEqual(statusCount(signups), { 403: 5, 429: 7 });
});

test('현재 비밀번호를 한꺼번에 넣어 보는 것도 5번까지만 받아 준다', async () => {
  const env = await fresh();
  const cookie = await setupParent(env);
  const tries = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    call(env, 'PUT', '/api/parent/password', { cookie, body: { current: 'wrong-pass-' + i, next: 'another-pass-1' }, now: T0 })));
  assert.deepEqual(statusCount(tries), { 401: 5, 429: 7 });
});

test('맞게 로그인한 것은 실패로 세지 않는다(여러 기기가 함께 로그인해도 막히지 않는다)', async () => {
  const env = await fresh();
  await setupParent(env);
  await signupKid(env);
  const kids = await Promise.all(Array.from({ length: 4 }, () =>
    call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'pw12' }, now: T0 })));
  assert.deepEqual(statusCount(kids), { 200: 4 });
  const parents = await Promise.all(Array.from({ length: 4 }, () =>
    call(env, 'POST', '/api/parent/login', { body: { password: 'parent-pass-1' }, now: T0 })));
  assert.deepEqual(statusCount(parents), { 200: 4 });
  const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_events WHERE ok = 0').first('n');
  assert.equal(fails, 0);
});

// 부모 로그인은 접속지별로 센다: 남이 일부러 틀려도 다른 곳에 있는 부모의 로그인은 막히지 않는다.
const parentLogin = (env, password, ip, now = T0) =>
  call(env, 'POST', '/api/parent/login', { body: { password }, headers: { 'CF-Connecting-IP': ip }, now });

test('다른 접속지에서 부모 비밀번호를 5번 틀려도 부모는 로그인할 수 있다', async () => {
  const env = await fresh();
  await setupParent(env);
  for (let i = 0; i < 5; i++) assert.equal((await parentLogin(env, 'wrong-pass-' + i, '203.0.113.9')).status, 401);
  assert.equal((await parentLogin(env, 'parent-pass-1', '203.0.113.9')).status, 429); // 틀린 쪽은 맞는 비밀번호도 막힌다
  assert.equal((await parentLogin(env, 'parent-pass-1', '198.51.100.7')).status, 200);
});

test('여러 접속지에서 나눠 틀려도 모두 합쳐 20번이면 부모 로그인이 막힌다', async () => {
  const env = await fresh();
  await setupParent(env);
  for (let net = 0; net < 4; net++) {
    for (let i = 0; i < 5; i++) assert.equal((await parentLogin(env, 'wrong-pass-' + i, `203.0.${net}.9`)).status, 401);
  }
  assert.equal((await parentLogin(env, 'parent-pass-1', '198.51.100.7')).status, 429);
  assert.equal((await parentLogin(env, 'parent-pass-1', '198.51.100.7', new Date(T0.getTime() + 11 * MIN))).status, 200);
});

test('아이 로그인은 접속지를 바꿔도 계정마다 5번까지만 틀릴 수 있다', async () => {
  const env = await fresh();
  await setupParent(env);
  await signupKid(env);
  const kidLogin = (password, ip) => call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password }, headers: { 'CF-Connecting-IP': ip }, now: T0 });
  for (let i = 0; i < 5; i++) assert.equal((await kidLogin('no' + i, `203.0.${i}.9`)).status, 401);
  assert.equal((await kidLogin('pw12', '198.51.100.7')).status, 429);
});
