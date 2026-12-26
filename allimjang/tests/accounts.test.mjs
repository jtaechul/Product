import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, cookieOf, setupParent, signupKid, makeFamily, loginParent } from './helpers/env.mjs';
import { ensureSchema } from '../src/schema.js';

const T0 = new Date('2026-12-28T01:00:00Z');
const MIN = 60000;
async function fresh() { const env = makeEnv(); await ensureSchema(env); return env; }

const codeOf = (env) => env.DB.prepare('SELECT family_code FROM families ORDER BY id LIMIT 1').first('family_code');
const setFamily = (env, open, status = 'active') => env.DB.prepare('UPDATE families SET signup_open = ?, status = ?').bind(open, status).run();

test('로그인 전에는 신청을 받는지만 알려 준다', async () => {
  const env = await fresh();
  assert.deepEqual(await (await call(env, 'GET', '/api/parent/state')).json(), { loggedIn: false, needsId: false, applyOpen: true });
});

test('부모는 아이디와 비밀번호로 로그인하고 로그아웃한다', async () => {
  const env = await fresh();
  await setupParent(env);
  const wrongPw = await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'wrong-pass-1' } });
  const noId = await call(env, 'POST', '/api/parent/login', { body: { loginId: 'nobody', password: 'parent-pass-1' } });
  assert.equal(wrongPw.status, 401); assert.equal(noId.status, 401);
  const said = await wrongPw.json();
  assert.equal(said.error.code, 'LOGIN_FAILED');
  assert.deepEqual(await noId.json(), said); // 어느 쪽이 틀렸는지 알려 주지 않는다
  const ok = await call(env, 'POST', '/api/parent/login', { body: { loginId: ' Garam_Mom ', password: 'parent-pass-1' } });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Set-Cookie'), /^__Host-parent=/);
  const cookie = cookieOf(ok);
  assert.deepEqual(await (await call(env, 'GET', '/api/parent/state', { cookie })).json(), { loggedIn: true, status: 'active', familyName: '가람네', mustChange: false });
  const out = await call(env, 'POST', '/api/parent/logout', { cookie });
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await (await call(env, 'GET', '/api/parent/state', { cookie })).json()).loggedIn, false);
});

test('가족 코드가 맞고 가입 받기가 켜져 있어야 가입된다', async () => {
  const env = await fresh();
  await makeFamily(env);
  const family_code = await codeOf(env);
  const body = { loginId: 'garam', password: 'pw12', name: '가람', familyCode: family_code };
  const wrong = await call(env, 'POST', '/api/kid/signup', { body: { ...body, familyCode: 'AAAAAA' } });
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).error.code, 'FAMILY_CODE');
  await setFamily(env, 0);
  const closed = await call(env, 'POST', '/api/kid/signup', { body });
  assert.equal(closed.status, 403);
  assert.equal((await closed.json()).error.code, 'SIGNUP_CLOSED');
  await setFamily(env, 1);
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
  await makeFamily(env);
  const family_code = await codeOf(env);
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
  await makeFamily(env);
  const family_code = await codeOf(env);
  await signupKid(env, { loginId: 'garam', name: '가람' });
  const r = await call(env, 'POST', '/api/kid/signup', { body: { loginId: 'GaRam', password: 'pw34', name: '나래', familyCode: family_code } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.code, 'ID_TAKEN');
});

test('아이는 여섯 명까지만 가입할 수 있다', async () => {
  const env = await fresh();
  await makeFamily(env);
  const family_code = await codeOf(env);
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
  for (let i = 0; i < 5; i++) await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'wrong-pass-' + i }, now: new Date(T0.getTime() + i * 1000) });
  const blocked = await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'parent-pass-1' }, now: new Date(T0.getTime() + 10000) });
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
  const { results } = await env.DB.prepare("SELECT kind, subject, ip_prefix, ok FROM auth_events WHERE kind <> 'parent_login' ORDER BY id").all();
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
  const tries = await Promise.all(guesses.map((password) => call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password }, now: T0 })));
  assert.deepEqual(statusCount(tries), { 401: 5, 429: 25 });
});

test('가족 코드도 한꺼번에 넣어 보는 것을 5번까지만 받아 준다. 다른 접속지의 가입은 막히지 않는다', async () => {
  const env = await fresh();
  const { code } = await makeFamily(env);
  const signup = (loginId, familyCode, ip) => call(env, 'POST', '/api/kid/signup', { body: { loginId, name: '아이', password: 'pw12', familyCode }, headers: { 'CF-Connecting-IP': ip }, now: T0 });
  const signups = await Promise.all(Array.from({ length: 12 }, (_, i) => signup('kid' + i, 'ZZZZZ' + (i % 10), '203.0.113.9')));
  assert.deepEqual(statusCount(signups), { 403: 5, 429: 7 });
  assert.equal((await signup('garam', code, '203.0.113.9')).status, 429);
  assert.equal((await signup('garam', code, '198.51.100.7')).status, 200);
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
    call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'parent-pass-1' }, now: T0 })));
  assert.deepEqual(statusCount(parents), { 200: 4 });
  const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_events WHERE ok = 0').first('n');
  assert.equal(fails, 0);
});

// 부모 로그인은 접속지별로 센다: 남이 일부러 틀려도 다른 곳에 있는 부모의 로그인은 막히지 않는다.
const parentLogin = (env, password, ip, now = T0) =>
  call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password }, headers: { 'CF-Connecting-IP': ip }, now });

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

test('두 가정의 가족 코드는 서로 다른 가정으로 들어가고, 같은 아이디는 가정이 달라도 쓸 수 없다', async () => {
  const env = await fresh();
  const a = await makeFamily(env);
  const b = await makeFamily(env, { name: '나래네', loginId: 'narae_mom' });
  await signupKid(env, { loginId: 'garam', name: '가람', familyCode: a.code });
  await signupKid(env, { loginId: 'narae', name: '나래', familyCode: b.code });
  const { results } = await env.DB.prepare('SELECT login_id, family_id FROM kids ORDER BY id').all();
  assert.deepEqual(results, [{ login_id: 'garam', family_id: a.id }, { login_id: 'narae', family_id: b.id }]);
  const same = await call(env, 'POST', '/api/kid/signup', { body: { loginId: 'garam', password: 'pw12', name: '다솜', familyCode: b.code } });
  assert.equal(same.status, 409);
});

test('멈춘 가정: 아이도 부모도 쓸 수 없고, 가입도 받지 않는다. 다시 쓰면 그대로 이어진다', async () => {
  const env = await fresh();
  const f = await makeFamily(env);
  const kid = await signupKid(env);
  await setFamily(env, 1, 'paused');
  const closed = [
    await call(env, 'GET', '/api/kid/today', { cookie: kid }),
    await call(env, 'GET', '/api/parent/overview', { cookie: f.cookie }),
    await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'pw12' } }),
    await call(env, 'POST', '/api/kid/signup', { body: { loginId: 'narae', password: 'pw12', name: '나래', familyCode: f.code } }),
  ];
  for (const r of closed) { assert.equal(r.status, 403); assert.equal((await r.json()).error.code, 'FAMILY_CLOSED'); }
  // 부모는 로그인해서 왜 안 되는지는 볼 수 있다.
  const cookie = await loginParent(env);
  assert.equal((await (await call(env, 'GET', '/api/parent/state', { cookie })).json()).status, 'paused');
  await setFamily(env, 1, 'active');
  assert.equal((await call(env, 'GET', '/api/kid/today', { cookie: kid })).status, 200);
  assert.equal((await call(env, 'GET', '/api/parent/overview', { cookie: f.cookie })).status, 200);
});

test('마지막으로 쓴 날은 하루에 한 번만 적는다', async () => {
  const env = await fresh();
  const f = await makeFamily(env);
  const used = () => env.DB.prepare('SELECT last_used FROM families').first('last_used');
  await call(env, 'GET', '/api/parent/overview', { cookie: f.cookie, now: T0 });
  assert.equal(await used(), '2026-12-28');
  await call(env, 'GET', '/api/parent/overview', { cookie: f.cookie, now: new Date(T0.getTime() + 86400000) });
  assert.equal(await used(), '2026-12-29');
});
