// 관리자 화면의 요청: 설치, 로그인, 신청 승인·거절, 가정 멈추기·지우기, 운영 설정.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX } from './helpers/smtp.mjs';
import { makeEnv, call, cookieOf, makeFamily, setupAdmin, signupKid, kidIdOf, addTask, loginParent, connectGmail, watchGmail } from './helpers/env.mjs';
import { ensureSchema } from '../src/schema.js';
import { getSettings, setSetting } from '../src/db.js';

const T0 = new Date('2026-12-28T01:00:00Z');
const MIN = 60000;
async function fresh() { const env = makeEnv(); await ensureSchema(env); return env; }
const errorOf = async (res) => (await res.json()).error.code;
const statusCount = (list) => list.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
const statusOf = (env, id) => env.DB.prepare('SELECT status FROM families WHERE id = ?').bind(id).first('status');

test('설치 코드가 맞아야 관리자 비밀번호를 정할 수 있고, 한 번만 된다', async () => {
  const env = await fresh();
  const setup = (body) => call(env, 'POST', '/api/admin/setup', { body, now: T0 });
  assert.deepEqual(await (await call(env, 'GET', '/api/admin/state')).json(), { needsSetup: true, loggedIn: false });
  const { admin_setup_code: setupCode } = await getSettings(env);
  assert.equal(await errorOf(await setup({ setupCode: 'WRONG', password: 'admin-pass-123' })), 'SETUP_CODE');
  assert.equal((await setup({ setupCode, password: 'seven77' })).status, 400); // 8자부터
  const ok = await setup({ setupCode: ` ${setupCode.toLowerCase()} `, password: 'eight888' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Set-Cookie'), /^__Host-admin=/);
  assert.equal(await errorOf(await setup({ setupCode, password: 'admin-pass-456' })), 'ALREADY_SETUP');
  const s = await getSettings(env);
  assert.equal(s.admin_setup_code, undefined); // 쓰고 나면 지운다
  assert.ok(!s.admin_pw.includes('eight888'));
  assert.deepEqual(await (await call(env, 'GET', '/api/admin/state', { cookie: cookieOf(ok) })).json(), { needsSetup: false, loggedIn: true });
});

test('설치 코드와 관리자 비밀번호는 접속지마다 5번까지만 틀릴 수 있다', async () => {
  const env = await fresh();
  const setups = await Promise.all(Array.from({ length: 12 }, () => call(env, 'POST', '/api/admin/setup', { body: { setupCode: 'WRONG', password: 'admin-pass-123' }, now: T0 })));
  assert.deepEqual(statusCount(setups), { 403: 5, 429: 7 });
  const env2 = await fresh();
  await setupAdmin(env2);
  const login = (password, ip, now = T0) => call(env2, 'POST', '/api/admin/login', { body: { password }, headers: { 'CF-Connecting-IP': ip }, now });
  assert.deepEqual(statusCount(await Promise.all(Array.from({ length: 12 }, (_, i) => login('wrong' + i, '203.0.113.9')))), { 401: 5, 429: 7 });
  assert.equal((await login('admin-pass-123', '203.0.113.9')).status, 429);
  const ok = await login('admin-pass-123', '198.51.100.7');
  assert.equal(ok.status, 200);
  assert.equal((await login('admin-pass-123', '203.0.113.9', new Date(T0.getTime() + 11 * MIN))).status, 200);
  await call(env2, 'POST', '/api/admin/logout', { cookie: cookieOf(ok), now: T0 });
  assert.equal((await call(env2, 'GET', '/api/admin/families', { cookie: cookieOf(ok), now: T0 })).status, 401);
});

test('관리자 비밀번호를 바꾸면 다른 기기의 관리자 로그인이 풀린다', async () => {
  const env = await fresh();
  const cookie = await setupAdmin(env);
  const other = cookieOf(await call(env, 'POST', '/api/admin/login', { body: { password: 'admin-pass-123' } }));
  const change = (current, next) => call(env, 'PUT', '/api/admin/password', { cookie, body: { current, next } });
  assert.equal((await change('nope', 'admin-pass-456')).status, 401);
  assert.equal((await change('admin-pass-123', 'seven77')).status, 400);
  const ok = await change('admin-pass-123', 'eight888');
  assert.equal(ok.status, 200);
  assert.equal((await call(env, 'GET', '/api/admin/families', { cookie: other })).status, 401);
  assert.equal((await call(env, 'GET', '/api/admin/families', { cookie: cookieOf(ok) })).status, 200);
});

async function office() {
  const env = await fresh();
  const cookie = await setupAdmin(env);
  const A = (method, path, body, now = T0) => call(env, method, path, { cookie, body, now });
  const act = (id, action, body = {}) => A('POST', `/api/admin/families/${id}/${action}`, body);
  const applyFor = async (loginId, familyName = '나래네') => {
    const res = await call(env, 'POST', '/api/parent/apply', { now: T0, headers: { 'CF-Connecting-IP': `203.0.${loginId.length}.${loginId.charCodeAt(0)}` },
      body: { familyName, loginId, password: 'parent-pass-1', note: '한마디', agree: true } });
    assert.equal(res.status, 200);
    return { cookie: cookieOf(res), id: await env.DB.prepare('SELECT family_id FROM parents WHERE login_id = ?').bind(loginId).first('family_id') };
  };
  return { env, A, act, applyFor };
}

test('신청 목록에서 승인하면 가족 코드가 생기고 그 부모가 바로 쓸 수 있다', async () => {
  const { env, A, act, applyFor } = await office();
  const n = await applyFor('narae_mom');
  const [row] = (await (await A('GET', '/api/admin/families')).json()).families;
  assert.deepEqual(row, { id: n.id, name: '나래네', status: 'pending', note: '한마디', owner: 'narae_mom', parents: 1, kids: 0, createdAt: T0.toISOString(), decidedAt: null, lastUsed: null });
  assert.equal((await act(n.id, 'approve')).status, 200);
  const settings = await call(env, 'GET', '/api/parent/settings', { cookie: n.cookie, now: T0 }); // 다시 로그인하지 않아도 열린다
  assert.equal(settings.status, 200);
  const { familyCode } = await settings.json();
  assert.match(familyCode, /^[2-9A-HJ-NP-Z]{6}$/);
  await signupKid(env, { loginId: 'narae', name: '나래', familyCode });
  assert.equal((await act(n.id, 'approve')).status, 409); // 이미 승인됨
});

test('거절하면 부모에게 거절이 보이고, 마음이 바뀌면 다시 승인할 수 있다', async () => {
  const { env, act, applyFor } = await office();
  const n = await applyFor('narae_mom');
  assert.equal((await act(n.id, 'reject')).status, 200);
  const state = async () => (await (await call(env, 'GET', '/api/parent/state', { cookie: n.cookie, now: T0 })).json()).status;
  assert.equal(await state(), 'rejected');
  assert.equal((await act(n.id, 'reject')).status, 409);
  assert.equal((await act(n.id, 'approve')).status, 200);
  assert.equal(await state(), 'active');
});

test('멈췄다가 다시 쓰면 가족 코드와 자료가 그대로다', async () => {
  const { env, act } = await office();
  const f = await makeFamily(env);
  await signupKid(env);
  assert.equal((await act(f.id, 'resume')).status, 409);
  assert.equal((await act(f.id, 'pause')).status, 200);
  assert.equal(await statusOf(env, f.id), 'paused');
  assert.equal((await act(f.id, 'approve')).status, 409); // 멈춘 가정은 "다시 쓰기"로만 연다
  assert.equal((await act(f.id, 'resume')).status, 200);
  assert.equal(await env.DB.prepare('SELECT family_code FROM families WHERE id = ?').bind(f.id).first('family_code'), f.code);
});

test('사용 중인 가정은 상한까지만 승인된다. 한꺼번에 눌러도 넘지 않는다', async () => {
  const { env, A, act, applyFor } = await office();
  const ids = [];
  for (const id of ['mom_a', 'mom_bb', 'mom_ccc']) ids.push((await applyFor(id)).id);
  assert.equal((await A('PUT', '/api/admin/settings', { maxFamilies: 2 })).status, 200);
  const all = await Promise.all(ids.map((id) => act(id, 'approve')));
  assert.deepEqual(statusCount(all), { 200: 2, 409: 1 });
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM families WHERE status = 'active'").first('n'), 2);
  const left = await env.DB.prepare("SELECT id FROM families WHERE status = 'pending'").first('id');
  assert.equal(await errorOf(await act(left, 'approve')), 'FAMILIES_FULL');
});

test('가정 지우기는 가정 이름을 그대로 적어야 하고, 사진까지 지운다', async () => {
  const { env, act } = await office();
  const f = await makeFamily(env);
  const kid = await signupKid(env);
  await addTask(env, await kidIdOf(env, 'garam'), { title: '문제집', proof: 'photo' });
  const { items } = await (await call(env, 'GET', '/api/kid/today', { cookie: kid, now: T0 })).json();
  const jpeg = new Uint8Array(500); jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  assert.equal((await call(env, 'POST', `/api/kid/items/${items[0].id}/photo?date=2026-12-28`, { cookie: kid, raw: jpeg, headers: { 'Content-Type': 'image/jpeg' }, now: T0 })).status, 200);
  assert.equal((await act(f.id, 'delete', { name: '나래네' })).status, 400);
  assert.equal((await act(f.id, 'delete')).status, 400);
  assert.equal(await statusOf(env, f.id), 'active');
  assert.equal((await act(f.id, 'delete', { name: '가람네' })).status, 200);
  assert.equal(await statusOf(env, f.id), null);
  assert.equal(env.PHOTOS.map.size, 0);
  assert.equal((await act(f.id, 'pause')).status, 404);
});

test('관리자의 어떤 답에도 아이 이름·아이디·과제·소감·메일 주소가 없다', async () => {
  const { env, A } = await office();
  const f = await makeFamily(env);
  const kid = await signupKid(env);
  await call(env, 'PUT', '/api/parent/settings', { cookie: f.cookie, body: { mailTo: ['family@test.invalid'] }, now: T0 });
  await addTask(env, await kidIdOf(env, 'garam'), { title: '비밀과제', proof: 'note' });
  const { items } = await (await call(env, 'GET', '/api/kid/today', { cookie: kid, now: T0 })).json();
  await call(env, 'POST', `/api/kid/items/${items[0].id}/done`, { cookie: kid, body: { date: '2026-12-28', note: '비밀소감' }, now: T0 });
  await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'nope' }, now: T0 });
  for (const path of ['/api/admin/state', '/api/admin/families', '/api/admin/settings', '/api/admin/auth-events']) {
    const res = await A('GET', path);
    assert.equal(res.status, 200, path);
    const text = (await res.text()).replaceAll('가람네', '').replaceAll('garam_mom', ''); // 가정 이름과 대표 부모 아이디는 보인다
    for (const hidden of ['가람', 'garam', '비밀과제', '비밀소감', 'family@test.invalid', f.code]) assert.ok(!text.includes(hidden), `${path}: ${hidden}`);
  }
  const { families } = await (await A('GET', '/api/admin/families')).json();
  assert.deepEqual([families[0].parents, families[0].kids, families[0].lastUsed], [1, 1, '2026-12-28']);
});

test('접속 기록에는 관리자 로그인과 가입 신청만 나온다', async () => {
  const { env, A, applyFor } = await office();
  await makeFamily(env); await signupKid(env);
  await applyFor('narae_mom');
  await call(env, 'POST', '/api/admin/login', { body: { password: 'nope' }, now: T0 });
  const { events } = await (await A('GET', '/api/admin/auth-events')).json();
  assert.deepEqual(events.map((e) => [e.kind, e.ok]), [['admin_login', false], ['apply', true], ['admin_setup', true]]);
});

test('운영 설정: 고친 것만 바뀐다', async () => {
  const { env, A } = await office();
  const first = await (await A('GET', '/api/admin/settings')).json();
  assert.deepEqual(first, { applyOpen: true, maxFamilies: 12, maxFamiliesTop: 30, adminMail: '', mailOn: false, mailBroken: false, mailToday: 0, mailLimit: 90, mailLimitReached: false, cronLastRun: null });
  const now = await (await A('PUT', '/api/admin/settings', { applyOpen: false, maxFamilies: 20 })).json();
  assert.deepEqual([now.applyOpen, now.maxFamilies], [false, 20]);
  const before = await getSettings(env);
  for (const body of [{ applyOpen: 1 }, { maxFamilies: 31 }, { maxFamilies: 0 }, { maxFamilies: '5' }, { maxFamilies: 5, applyOpen: 'yes' }]) assert.equal((await A('PUT', '/api/admin/settings', body)).status, 400, JSON.stringify(body));
  assert.deepEqual(await getSettings(env), before);
});

test('지메일 연결: 주소와 16글자 암호를 넣으면 시험 메일이 가고, 그때만 저장된다', async () => {
  const { env, A } = await office();
  const sent = watchGmail(env);
  const settings = async () => (await A('GET', '/api/admin/settings')).text();
  const pasted = ` ${BOX.pass.match(/.{4}/g).join(' ')}\n`; // 구글 화면에는 네 글자씩 띄어 보인다
  for (const body of [{}, { mail: BOX.user }, { mail: BOX.user, pass: 'short' }, { mail: 'admin@test.invalid', pass: BOX.pass }, { mail: `a b${BOX.user}`, pass: BOX.pass }]) {
    assert.equal((await A('PUT', '/api/admin/mail', body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(await (await A('PUT', '/api/admin/mail', { mail: BOX.user, pass: 'ponmlkjihgfedcba' })).json(), { sent: false, reason: 'BAD_LOGIN', notSent: true });
  assert.equal(JSON.parse(await settings()).mailOn, false, '틀린 암호는 저장하지 않는다');
  assert.equal(JSON.parse(await settings()).mailBroken, false);
  assert.deepEqual(await (await A('PUT', '/api/admin/mail', { mail: ` ${BOX.user.toUpperCase()} `, pass: pasted })).json(), { sent: true });
  assert.deepEqual(sent.map((m) => m.to), [[BOX.user]]);
  for (const part of ['지메일이 연결되었습니다', '받을 메일 주소', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  assert.ok(!sent[0].text.includes('끝난'), '아이 알림을 받을 주소는 부모 화면에서 따로 넣어야 한다');
  const text = await settings();
  assert.ok(!text.includes(BOX.pass));
  assert.deepEqual([JSON.parse(text).mailOn, JSON.parse(text).adminMail], [true, BOX.user]);
  // 끊으면 더 나가지 않는다. 주소는 다시 연결할 때 쓰도록 남는다.
  assert.equal((await A('DELETE', '/api/admin/mail')).status, 200);
  assert.deepEqual([JSON.parse(await settings()).mailOn, JSON.parse(await settings()).adminMail], [false, BOX.user]);
  assert.deepEqual(await (await A('POST', '/api/admin/mail/test', {})).json(), { sent: false, reason: 'NO_MAILBOX' });
});

test('시험 메일은 관리자 주소로 가고, 오늘 보낸 수에 들어간다. 한도에 닿으면 화면에 알린다', async () => {
  const { env, A } = await office();
  const sent = await connectGmail(env);
  assert.deepEqual(await (await A('POST', '/api/admin/mail/test', {})).json(), { sent: true });
  assert.deepEqual(sent[0].to, [BOX.user]);
  assert.ok(sent[0].text.includes('https://test.local/admin/'));
  assert.equal((await (await A('GET', '/api/admin/settings')).json()).mailToday, 1);
  await env.DB.prepare("INSERT INTO mail_log (date, kind, family_id, kid_id, rcpt, sent_at) VALUES ('2026-12-28', 'done', 7, 1, 89, 'x')").run();
  assert.equal((await (await A('POST', '/api/admin/mail/test', {}, new Date(T0.getTime() + MIN))).json()).reason, 'LIMIT');
  assert.equal((await (await A('GET', '/api/admin/settings')).json()).mailLimitReached, true);
});

test('옮겨 온 1번 가정이나 그 가정의 아이를 지우면 옮기기 전 사본도 함께 지운다', async () => {
  const { env, act } = await office();
  const f = await makeFamily(env);
  assert.equal(f.id, 1);
  const kid = await signupKid(env);
  const backup = () => env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'backup_v1_%'").first('n');
  await env.DB.exec('CREATE TABLE backup_v1_kids (id INTEGER)');
  const other = await makeFamily(env, { name: '나래네', loginId: 'narae_mom' });
  await act(other.id, 'delete', { name: '나래네' });
  assert.equal(await backup(), 1);
  const id = await kidIdOf(env, 'garam');
  assert.equal((await call(env, 'DELETE', `/api/parent/kids/${id}`, { cookie: await loginParent(env) })).status, 200);
  assert.equal(await backup(), 0);
  assert.ok(kid);
  await env.DB.exec('CREATE TABLE backup_v1_kids (id INTEGER)');
  await act(1, 'delete', { name: '가람네' });
  assert.equal(await backup(), 0);
});
