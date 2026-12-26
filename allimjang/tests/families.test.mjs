// 새 가정 신청, 초대 코드로 들어오기, 대표 부모가 하는 일, 임시 비밀번호.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, cookieOf, makeFamily, loginParent, setupAdmin, setRelay } from './helpers/env.mjs';
import { ensureSchema } from '../src/schema.js';
import { setSetting } from '../src/db.js';

const T0 = new Date('2026-12-28T01:00:00Z');
const later = (ms) => new Date(T0.getTime() + ms);
const DAY = 86400000;
async function fresh() { const env = makeEnv(); await ensureSchema(env); return env; }
const statusCount = (list) => list.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
const errorOf = async (res) => (await res.json()).error.code;

const FORM = { familyName: '나래네', loginId: 'narae_mom', password: 'parent-pass-1', note: '가람 친구 나래 엄마예요', agree: true };
const apply = (env, over = {}, { ip = '203.0.113.9', now = T0 } = {}) =>
  call(env, 'POST', '/api/parent/apply', { body: { ...FORM, ...over }, headers: { 'CF-Connecting-IP': ip }, now });

test('신청하면 승인 대기로 만들어지고, 승인 전에는 상태만 볼 수 있다', async () => {
  const env = await fresh();
  const res = await apply(env, { loginId: ' Narae_Mom ' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'pending' });
  const cookie = cookieOf(res);
  assert.match(cookie, /^__Host-parent=/);
  assert.deepEqual(await (await call(env, 'GET', '/api/parent/state', { cookie, now: T0 })).json(), { loggedIn: true, status: 'pending', familyName: '나래네', mustChange: false });
  for (const [method, path] of [['GET', '/api/parent/settings'], ['GET', '/api/parent/overview'], ['POST', '/api/parent/invite'], ['PUT', '/api/parent/password'], ['POST', '/api/parent/mail/test']]) {
    const r = await call(env, method, path, { cookie, body: method === 'GET' ? undefined : {}, now: T0 });
    assert.equal(r.status, 403, path); assert.equal(await errorOf(r), 'FAMILY_CLOSED');
  }
  const f = await env.DB.prepare('SELECT * FROM families').first();
  assert.deepEqual([f.name, f.status, f.note, f.family_code, f.agreed_at], ['나래네', 'pending', '가람 친구 나래 엄마예요', null, T0.toISOString()]);
  const p = await env.DB.prepare('SELECT * FROM parents').first();
  assert.deepEqual([p.family_id, p.login_id, p.is_owner], [f.id, 'narae_mom', 1]);
  assert.ok(!JSON.stringify(p).includes('parent-pass-1'));
  // 로그아웃했다가 다시 로그인해도 결과를 볼 수 있다.
  const again = await loginParent(env, 'narae_mom');
  assert.equal((await (await call(env, 'GET', '/api/parent/state', { cookie: again })).json()).status, 'pending');
});

test('신청 입력 검증: 동의하지 않으면 신청되지 않는다', async () => {
  const env = await fresh();
  for (const over of [{ familyName: '' }, { familyName: '가'.repeat(21) }, { loginId: 'ab' }, { password: 'short' }, { note: '' }, { note: '가'.repeat(61) }, { agree: false }, { agree: 'yes' }, { agree: undefined }]) {
    const r = await apply(env, over);
    assert.equal(r.status, 400, JSON.stringify(over)); assert.equal(await errorOf(r), 'BAD_INPUT');
  }
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM families').first('n'), 0);
});

test('신청 받기를 끄면 신청할 수 없다', async () => {
  const env = await fresh();
  await setSetting(env, 'apply_open', '0');
  const r = await apply(env);
  assert.equal(r.status, 403); assert.equal(await errorOf(r), 'APPLY_CLOSED');
  assert.equal((await (await call(env, 'GET', '/api/parent/state')).json()).applyOpen, false);
});

test('이미 있는 부모 아이디로는 신청할 수 없고, 아이디를 알아내려는 시도는 5번까지만 받는다', async () => {
  const env = await fresh();
  await makeFamily(env);
  for (let i = 0; i < 5; i += 1) { const r = await apply(env, { loginId: 'garam_mom' }); assert.equal(r.status, 409); assert.equal(await errorOf(r), 'ID_TAKEN'); }
  assert.equal((await apply(env, { loginId: 'garam_mom' })).status, 429);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM families').first('n'), 1);
});

test('신청 한도를 다 쓴 접속지에는 아이디가 있는지 없는지 알려 주지 않는다', async () => {
  const env = await fresh();
  await makeFamily(env);
  for (let i = 0; i < 3; i += 1) assert.equal((await apply(env, { loginId: `mom_${i}` })).status, 200);
  for (const loginId of ['garam_mom', 'nobody_here']) { const r = await apply(env, { loginId }); assert.equal(r.status, 429); assert.equal(await errorOf(r), 'APPLY_LIMIT', loginId); }
});

test('같은 접속지에서는 하루 3번까지만 신청된다. 한꺼번에 보내도 같다', async () => {
  const env = await fresh();
  const many = await Promise.all(Array.from({ length: 8 }, (_, i) => apply(env, { loginId: `mom_${i}` })));
  assert.equal(statusCount(many)[200], 3);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM families').first('n'), 3);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM parents').first('n'), 3);
  assert.equal((await apply(env, { loginId: 'mom_x' }, { ip: '198.51.100.7' })).status, 200); // 다른 곳에서는 된다
  assert.equal((await apply(env, { loginId: 'mom_y' }, { now: later(25 * 3600000) })).status, 200); // 하루가 지나면 된다
});

test('승인 대기 중인 신청은 모두 합쳐 10건까지다', async () => {
  const env = await fresh();
  for (let i = 0; i < 10; i += 1) assert.equal((await apply(env, { loginId: `mom_${i}` }, { ip: `203.0.${i}.9` })).status, 200);
  const r = await apply(env, { loginId: 'mom_x' }, { ip: '198.51.100.7' });
  assert.equal(r.status, 429); assert.equal(await errorOf(r), 'APPLY_LIMIT');
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM parents').first('n'), 10);
});

test('같은 아이디로 동시에 신청해도 한 가정만 만들어진다', async () => {
  const env = await fresh();
  const two = await Promise.all([apply(env, {}, { ip: '203.0.113.9' }), apply(env, { familyName: '다솜네' }, { ip: '198.51.100.7' })]);
  assert.deepEqual(statusCount(two), { 200: 1, 409: 1 });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM families').first('n'), 1);
});

test('새 신청은 관리자 메일로 한 시간에 한 통만 알리고, 누구인지는 적지 않는다', async () => {
  const env = await fresh();
  await setRelay(env); await setSetting(env, 'admin_mail', 'admin@test.invalid');
  const sent = [];
  env.__fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{"ok":true}'); };
  await apply(env); await apply(env, { loginId: 'dasom_mom', familyName: '다솜네' });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, ['admin@test.invalid']);
  assert.ok(sent[0].text.includes('https://test.local/admin/'));
  for (const hidden of ['나래', 'narae', '가람 친구']) assert.ok(!JSON.stringify(sent[0]).includes(hidden), hidden);
  await apply(env, { loginId: 'mom_3' }, { now: later(3600000) });
  assert.equal(sent.length, 2);
});

// ───────── 초대 코드 ─────────
async function home() {
  const env = await fresh();
  const f = await makeFamily(env);
  const P = (method, path, body, cookie = f.cookie, now = T0) => call(env, method, path, { cookie, body, now });
  const invite = async (now = T0) => (await P('POST', '/api/parent/invite', {}, f.cookie, now)).json();
  const join = (over = {}, { now = T0, ip = '203.0.113.9' } = {}) =>
    call(env, 'POST', '/api/parent/join', { body: { loginId: 'garam_dad', password: 'parent-pass-2', ...over }, headers: { 'CF-Connecting-IP': ip }, now });
  return { env, f, P, invite, join };
}

test('초대 코드로 배우자가 자기 계정을 만들어 바로 들어온다. 코드는 한 번만 쓸 수 있다', async () => {
  const { env, f, P, invite, join } = await home();
  const { code, expiresAt } = await invite();
  assert.match(code, /^[2-9A-HJ-NP-Z]{8}$/);
  assert.equal(expiresAt, later(7 * DAY).toISOString());
  const res = await join({ inviteCode: ` ${code.toLowerCase()} ` });
  assert.equal(res.status, 200);
  const dad = cookieOf(res);
  const s = await (await P('GET', '/api/parent/settings', undefined, dad)).json();
  assert.equal(s.isOwner, false); assert.equal(s.invite, null);
  assert.deepEqual(s.parents.map((p) => [p.loginId, p.isOwner, p.isMe]), [['garam_mom', true, false], ['garam_dad', false, true]]);
  assert.equal(await env.DB.prepare("SELECT family_id FROM parents WHERE login_id = 'garam_dad'").first('family_id'), f.id);
  const reuse = await join({ inviteCode: code, loginId: 'someone' });
  assert.equal(reuse.status, 403); assert.equal(await errorOf(reuse), 'INVITE_CODE');
});

test('초대 코드는 7일이 지나거나 새로 만들면 못 쓴다. 틀린 코드는 5번까지만 받는다', async () => {
  const { invite, join } = await home();
  const old = (await invite()).code;
  assert.equal((await join({ inviteCode: old }, { now: later(7 * DAY + 1000) })).status, 403);
  const fresh2 = (await invite()).code;
  assert.notEqual(fresh2, old);
  assert.equal((await join({ inviteCode: old }, { ip: '198.51.100.1' })).status, 403);
  const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => join({ inviteCode: `ZZZZZZZ${i % 8 + 2}` }, { ip: '192.0.2.5' })));
  assert.deepEqual(statusCount(tries), { 403: 5, 429: 7 });
  assert.equal((await join({ inviteCode: fresh2 })).status, 200);
});

test('초대 코드를 동시에 두 번 써도 한 사람만 들어온다', async () => {
  const { env, invite, join } = await home();
  const { code } = await invite();
  const two = await Promise.all([join({ inviteCode: code }), join({ inviteCode: code, loginId: 'someone' })]);
  assert.deepEqual(statusCount(two), { 200: 1, 403: 1 });
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM parents').first('n'), 2);
});

test('있는 아이디로 들어오려 하면 코드는 그대로 남아 다시 쓸 수 있다', async () => {
  const { invite, join } = await home();
  const { code } = await invite();
  const r = await join({ inviteCode: code, loginId: 'garam_mom' });
  assert.equal(r.status, 409); assert.equal(await errorOf(r), 'ID_TAKEN');
  assert.equal((await join({ inviteCode: code })).status, 200);
});

test('한 가정의 부모는 4명까지다', async () => {
  const { P, invite, join } = await home();
  for (let i = 0; i < 3; i += 1) assert.equal((await join({ inviteCode: (await invite()).code, loginId: `parent_${i}` })).status, 200);
  const r = await P('POST', '/api/parent/invite', {});
  assert.equal(r.status, 409); assert.equal(await errorOf(r), 'PARENTS_FULL');
});

test('멈춘 가정에는 초대 코드로도 들어올 수 없다', async () => {
  const { env, invite, join } = await home();
  const { code } = await invite();
  await env.DB.exec("UPDATE families SET status = 'paused'");
  assert.equal(await errorOf(await join({ inviteCode: code })), 'FAMILY_CLOSED');
});

// ───────── 대표 부모 ─────────
async function couple() {
  const h = await home();
  const dad = cookieOf(await h.join({ inviteCode: (await h.invite()).code }));
  const dadId = await h.env.DB.prepare("SELECT id FROM parents WHERE login_id = 'garam_dad'").first('id');
  return { ...h, dad, dadId };
}

test('대표가 아닌 부모는 다른 부모와 가정을 지우거나 임시 비밀번호를 정할 수 없다', async () => {
  const { P, f, dad } = await couple();
  for (const [method, path, body] of [['DELETE', `/api/parent/parents/${f.parentId}`], ['POST', `/api/parent/parents/${f.parentId}/password`, { password: 'temp-pass-1' }], ['POST', '/api/parent/family/delete', { name: '가람네' }]]) {
    const r = await P(method, path, body, dad);
    assert.equal(r.status, 403, path); assert.equal(await errorOf(r), 'OWNER_ONLY');
  }
  assert.equal((await P('GET', '/api/parent/overview', undefined, dad)).status, 200); // 아이 관리는 똑같이 할 수 있다
  assert.equal((await P('PUT', '/api/parent/family', { name: '우리 가족' }, dad)).status, 200);
  assert.equal((await (await P('GET', '/api/parent/settings')).json()).familyName, '우리 가족');
  assert.equal((await P('PUT', '/api/parent/family', { name: '가'.repeat(21) }, dad)).status, 400);
});

test('대표 부모가 다른 부모 계정을 지우면 바로 로그인이 풀린다. 자기 자신은 지울 수 없다', async () => {
  const { P, f, dad, dadId } = await couple();
  assert.equal((await P('DELETE', `/api/parent/parents/${f.parentId}`)).status, 404);
  assert.equal((await P('DELETE', `/api/parent/parents/${dadId}`)).status, 200);
  assert.equal((await P('GET', '/api/parent/overview', undefined, dad)).status, 401);
  assert.equal((await P('GET', '/api/parent/overview')).status, 200);
});

test('내보내거나 임시 비밀번호를 정한 부모는 남아 있던 초대 코드로 다시 들어올 수 없다', async () => {
  for (const act of ['remove', 'reset']) {
    const { env, P, dadId, invite, join } = await couple();
    const { code } = await invite(); // 그 부모도 설정 화면에서 볼 수 있던 코드
    const r = act === 'remove' ? await P('DELETE', `/api/parent/parents/${dadId}`) : await P('POST', `/api/parent/parents/${dadId}/password`, { password: 'temp-pass-1' });
    assert.equal(r.status, 200);
    const back = await join({ inviteCode: code, loginId: 'garam_dad2' });
    assert.equal(back.status, 403, act); assert.equal(await errorOf(back), 'INVITE_CODE');
    assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM parents WHERE login_id = 'garam_dad2'").first('n'), 0);
  }
});

test('가정을 지우면 계정을 만들기 전에 남은 로그인 시도 기록까지 지워진다', async () => {
  const env = await fresh();
  await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'wrong-pass-1' }, now: T0 }); // 아직 없는 아이디
  await call(env, 'POST', '/api/parent/login', { body: { loginId: 'narae_mom', password: 'wrong-pass-1' }, now: T0 });
  const f = await makeFamily(env);
  assert.equal((await call(env, 'POST', '/api/parent/family/delete', { cookie: f.cookie, body: { name: '가람네' }, now: T0 })).status, 200);
  const { results } = await env.DB.prepare('SELECT DISTINCT subject FROM auth_events').all();
  assert.deepEqual(results.map((r) => r.subject), ['narae_mom']);
});

test('임시 비밀번호: 로그인이 풀리고, 새 비밀번호를 정해야만 화면이 열리며, 누가 정했는지 기록에 남는다', async () => {
  const { env, P, dad, dadId } = await couple();
  assert.equal((await P('POST', `/api/parent/parents/${dadId}/password`, { password: 'short' })).status, 400);
  assert.equal((await P('POST', `/api/parent/parents/${dadId}/password`, { password: 'temp-pass-1' })).status, 200);
  assert.equal((await P('GET', '/api/parent/overview', undefined, dad)).status, 401);
  const temp = await loginParent(env, 'garam_dad', 'temp-pass-1', { now: T0 });
  assert.equal((await (await P('GET', '/api/parent/state', undefined, temp)).json()).mustChange, true);
  for (const path of ['/api/parent/overview', '/api/parent/settings', '/api/parent/auth-events']) {
    const r = await P('GET', path, undefined, temp);
    assert.equal(r.status, 403, path); assert.equal(await errorOf(r), 'PASSWORD_CHANGE');
  }
  assert.equal((await P('PUT', '/api/parent/password', { current: 'temp-pass-1', next: 'temp-pass-1' }, temp)).status, 400); // 같은 비밀번호는 안 된다
  const done = await P('PUT', '/api/parent/password', { current: 'temp-pass-1', next: 'parent-pass-3' }, temp);
  assert.equal(done.status, 200);
  const mine = cookieOf(done);
  assert.equal((await P('GET', '/api/parent/overview', undefined, mine)).status, 200);
  const { events } = await (await P('GET', '/api/parent/auth-events', undefined, mine)).json();
  const reset = events.find((e) => e.kind === 'pw_reset');
  assert.equal(reset.subject, 'garam_dad, 정한 사람 garam_mom');
});

test('관리자가 정한 대표 부모의 임시 비밀번호도 그 가정의 접속 기록에 남는다', async () => {
  const { env, P, f } = await couple();
  const admin = await setupAdmin(env);
  assert.equal((await call(env, 'POST', `/api/admin/families/${f.id}/owner-password`, { cookie: admin, body: { password: 'temp-pass-1' }, now: T0 })).status, 200);
  assert.equal((await P('GET', '/api/parent/overview')).status, 401);
  const mine = cookieOf(await P('PUT', '/api/parent/password', { current: 'temp-pass-1', next: 'parent-pass-3' }, await loginParent(env, 'garam_mom', 'temp-pass-1', { now: T0 })));
  const { events } = await (await P('GET', '/api/parent/auth-events', undefined, mine)).json();
  assert.equal(events.find((e) => e.kind === 'pw_reset').subject, 'garam_mom, 정한 사람 관리자');
});

test('부모의 비밀번호를 바꿔도 다른 부모의 로그인은 풀리지 않는다', async () => {
  const { P, dad } = await couple();
  assert.equal((await P('PUT', '/api/parent/password', { current: 'parent-pass-1', next: 'parent-pass-7' })).status, 200);
  assert.equal((await P('GET', '/api/parent/overview', undefined, dad)).status, 200);
});
