import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeDone, composeEvening, composeNotStarted, composeCurriculum, composeTest, composeApply, sendOnce, FAMILY_DAILY, TOTAL_DAILY } from '../src/mailer.js';
import { makeEnv, call, makeFamily, connectGmail, watchGmail } from './helpers/env.mjs';
import { getSettings } from '../src/db.js';

const URL = 'https://test.local/parent/';
const NOW = new Date('2026-12-28T01:00:00Z');
const DATE = '2026-12-28';
const mail = { subject: '제목', text: '본문' };

test('완료 메일에는 몇 개를 끝냈는지와 연속 도장, 부모 화면 주소만 있다', () => {
  const m = composeDone({ kidName: '가람', label: '12월 28일 월요일', total: 5, streak: 3, parentUrl: URL });
  assert.match(m.subject, /가람/);
  assert.match(m.subject, /12월 28일/);
  for (const part of ['5개', '3일', URL]) assert.ok(m.text.includes(part), part);
  assert.ok(!m.text.includes('/api/photo'));
  assert.ok(!/<[a-z]/i.test(m.text), '일반 글자만');
});

test('제목에는 줄바꿈이 들어가지 않는다', () => {
  const m = composeDone({ kidName: '가\r\n람', label: '12월 28일', total: 1, streak: 1, parentUrl: URL });
  assert.ok(!/[\r\n]/.test(m.subject));
});

test('저녁 요약에는 아이별로 했는지 안 했는지와 연속 도장 수가 있다', () => {
  const m = composeEvening({
    label: '12월 28일 월요일', parentUrl: URL,
    kids: [{ name: '가람', done: 2, total: 3, streak: 4 }, { name: '나래', done: 2, total: 2, streak: 1 }, { name: '다솜', done: 0, total: 2, streak: 0 }],
  });
  for (const part of ['가람: 3개 중 2개 완료 (1개 남음), 연속 도장 4일', '나래: 2개 중 2개 완료 (모두 끝냄)', '다솜: 2개 중 0개 완료 (아직 시작하지 않음)', URL]) assert.ok(m.text.includes(part), part);
});

test('미시작 경고와 커리큘럼 안내 문구', () => {
  const late = composeNotStarted({ label: '12월 28일 월요일', names: ['가람', '나래'], parentUrl: URL });
  assert.ok(late.text.includes('가람') && late.text.includes('나래') && late.text.includes(URL));
  const cur = composeCurriculum({ kidName: '가람', grade: 1, term: { grade: 2, semester: 1 }, courses: ['만점왕 국어 2-1', '만점왕 수학 2-1'], parentUrl: URL });
  for (const part of ['가람', '1학년으로', '2학년 1학기', '만점왕 국어 2-1', '만점왕 수학 2-1', URL]) assert.ok(cur.text.includes(part), part);
  assert.ok(composeTest({ url: URL }).text.includes(URL));
  assert.ok(composeApply({ adminUrl: 'https://test.local/admin/' }).text.includes('https://test.local/admin/'));
  // 주소를 모르면 주소 줄 없이 만든다.
  assert.ok(!composeNotStarted({ label: 'x', names: ['가람'], parentUrl: '' }).text.includes('undefined'));
});

// ----- sendOnce -----
async function ready({ gmail = true, mailTo = ['parent@test.invalid'] } = {}) {
  const env = makeEnv();
  const f = await makeFamily(env);
  const sent = gmail ? await connectGmail(env) : watchGmail(env);
  const setMail = (cookie, list) => call(env, 'PUT', '/api/parent/settings', { cookie, body: { mailTo: list } });
  if (gmail) assert.equal((await setMail(f.cookie, mailTo)).status, 200);
  const logCount = async () => env.DB.prepare('SELECT COUNT(*) AS n FROM mail_log').first('n');
  const send = (over = {}) => sendOnce(env, { date: DATE, kind: 'done', familyId: f.id, kidId: 1, ...over }, mail, NOW);
  return { env, f, parent: f.cookie, sent, logCount, send, setMail };
}

test('받는 주소가 없거나 지메일이 연결되지 않았으면 보내지 않는다', async () => {
  const { env, parent, sent, send, setMail } = await ready({ gmail: false });
  assert.deepEqual(await send(), { sent: false, reason: 'NO_ADDRESS' });
  await setMail(parent, ['parent@test.invalid']);
  assert.deepEqual(await send(), { sent: false, reason: 'NO_MAILBOX' });
  assert.equal(sent.length, 0);
  await connectGmail(env);
  assert.deepEqual(await send(), { sent: true });
});

test('같은 날짜·종류·아이의 메일은 한 번만 간다', async () => {
  const { sent, send, logCount } = await ready();
  assert.deepEqual(await send(), { sent: true });
  assert.deepEqual(await send(), { sent: false, reason: 'DUP' });
  assert.deepEqual(await send({ kidId: 2 }), { sent: true });
  assert.deepEqual(await send({ date: '2026-12-29' }), { sent: true });
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0], { to: ['parent@test.invalid'], subject: '제목', text: '본문' });
  assert.equal(await logCount(), 3);
});

test('두 가정의 메일은 각자의 주소로만 가고, 한 가정이 보냈다고 다른 가정이 막히지 않는다', async () => {
  const { env, sent, send, setMail } = await ready();
  const b = await makeFamily(env, { name: '나래네', loginId: 'narae_mom' });
  await setMail(b.cookie, ['other@test.invalid']);
  assert.deepEqual(await send({ kind: 'evening', kidId: 0 }), { sent: true });
  assert.deepEqual(await send({ kind: 'evening', kidId: 0, familyId: b.id }), { sent: true });
  assert.deepEqual(sent.map((m) => m.to), [['parent@test.invalid'], ['other@test.invalid']]);
});

test('설정에서 끈 메일은 가지 않는다', async () => {
  const { env, parent, sent, send } = await ready();
  await call(env, 'PUT', '/api/parent/settings', { cookie: parent, body: { mailDone: false, mailEvening: false, mailNotstarted: false } });
  for (const kind of ['done', 'evening', 'notstarted']) assert.deepEqual(await send({ kind, kidId: 0 }), { sent: false, reason: 'OFF' });
  assert.deepEqual(await send({ kind: 'curriculum' }), { sent: true });
  assert.deepEqual(await send({ kind: 'test', kidId: 0 }), { sent: true });
  assert.equal(sent.length, 2);
});

test('지메일이 받지 않으면 기록에 남지 않고, 다시 보낼 수 있다', async () => {
  const { env, send, logCount } = await ready();
  watchGmail(env, (n) => (n === 1 ? 'refuse' : ''));
  assert.deepEqual(await send(), { sent: false, reason: 'MAIL_REFUSED', notSent: true });
  assert.equal(await logCount(), 0);
  assert.deepEqual(await send(), { sent: true });
});

test('한 가정은 받는 사람 수로 하루 8까지다. 시험 메일은 여러 번 갈 수 있지만 한도에는 들어간다', async () => {
  const { sent, send } = await ready({ mailTo: ['mom@test.invalid', 'dad@test.invalid'] });
  assert.equal(FAMILY_DAILY, 8);
  for (let i = 0; i < 2; i += 1) assert.deepEqual(await send({ kind: 'test', kidId: 0 }), { sent: true });
  for (let i = 1; i <= 2; i += 1) assert.deepEqual(await send({ kidId: i }), { sent: true });
  assert.deepEqual(await send({ kidId: 9 }), { sent: false, reason: 'FAMILY_LIMIT' });
  assert.deepEqual(await send({ kind: 'test', kidId: 0 }), { sent: false, reason: 'FAMILY_LIMIT' });
  assert.equal(sent.length, 4);
  assert.deepEqual(await send({ kidId: 9, date: '2026-12-29' }), { sent: true }); // 다음 날은 다시 보낼 수 있다
});

test('모든 가정을 합쳐 하루 90까지이고, 닿으면 그날을 적어 관리자가 알 수 있다', async () => {
  const { env, sent, send } = await ready();
  assert.equal(TOTAL_DAILY, 90);
  // 다른 가정들이 이미 89명에게 보낸 상황
  await env.DB.prepare("INSERT INTO mail_log (date, kind, family_id, kid_id, rcpt, sent_at) VALUES (?, 'done', 77, 1, 89, 'x')").bind(DATE).run();
  assert.deepEqual(await send(), { sent: true });
  assert.equal((await getSettings(env)).mail_limit_date, undefined);
  assert.deepEqual(await send({ kidId: 2 }), { sent: false, reason: 'LIMIT' });
  assert.equal((await getSettings(env)).mail_limit_date, DATE);
  assert.equal(sent.length, 1);
});

test('한꺼번에 보내도 가정 한도를 넘지 않는다', async () => {
  const { sent, send } = await ready();
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => send({ kidId: i + 1 })));
  assert.equal(all.filter((r) => r.sent).length, 8);
  assert.equal(sent.length, 8);
});

test('알 수 없는 종류는 보내지 않는다', async () => {
  const { sent, send } = await ready();
  assert.deepEqual(await send({ kind: 'other' }), { sent: false, reason: 'BAD_KIND' });
  assert.equal(sent.length, 0);
});

test('방학이 시작되기 전에는 시험 메일만 간다', async () => {
  const env = makeEnv();
  const f = await makeFamily(env);
  const sent = await connectGmail(env);
  await env.DB.prepare("UPDATE families SET mail_to = ?, vacation_start = '2027-01-05' WHERE id = ?").bind(JSON.stringify(['mom@test.invalid']), f.id).run();
  const send = (kind, date) => sendOnce(env, { date, kind, familyId: f.id, kidId: 1 }, mail, NOW);
  for (const kind of ['done', 'evening', 'notstarted', 'curriculum']) assert.equal((await send(kind, '2027-01-04')).reason, 'NOT_YET', kind);
  assert.equal(sent.length, 0);
  assert.equal((await send('test', '2027-01-04')).sent, true);
  assert.equal((await send('curriculum', '2027-01-05')).sent, true);
});
