import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeDone, composeEvening, composeNotStarted, composeCurriculum, composeTest, sendOnce } from '../src/mailer.js';
import { makeEnv, call, setupParent } from './helpers/env.mjs';

const URL = 'https://test.local/parent/';
const NOW = new Date('2026-12-28T01:00:00Z');
const DATE = '2026-12-28';
const mail = { subject: '제목', text: '본문' };

test('완료 메일에는 과제 이름과 소감, 부모 화면 주소가 있고 사진 주소는 없다', () => {
  const m = composeDone({
    kidName: '가람', label: '12월 28일 월요일', parentUrl: URL,
    items: [{ title: '일기 쓰기', note: null }, { title: '만점왕 국어 5-2 1강', note: '시가 재미있었다' }],
  });
  assert.match(m.subject, /가람/);
  assert.match(m.subject, /12월 28일/);
  for (const part of ['일기 쓰기', '만점왕 국어 5-2 1강', '시가 재미있었다', URL]) assert.ok(m.text.includes(part), part);
  assert.ok(!m.text.includes('/api/photo'));
  assert.ok(!/<[a-z]/i.test(m.text), '일반 글자만');
});

test('제목에는 줄바꿈이 들어가지 않는다', () => {
  const m = composeDone({ kidName: '가\r\n람', label: '12월 28일', items: [], parentUrl: URL });
  assert.ok(!/[\r\n]/.test(m.subject));
});

test('저녁 요약에는 아이별 달성 수, 못 한 과제, 연속 도장 수가 있다', () => {
  const m = composeEvening({
    label: '12월 28일 월요일', parentUrl: URL,
    kids: [{ name: '가람', done: 2, total: 3, missing: ['수학 문제집 12~15쪽'], streak: 4 }, { name: '나래', done: 2, total: 2, missing: [], streak: 1 }],
  });
  for (const part of ['가람', '2/3', '수학 문제집 12~15쪽', '4일', '나래', '2/2', URL]) assert.ok(m.text.includes(part), part);
});

test('미시작 경고와 커리큘럼 안내 문구', () => {
  const late = composeNotStarted({ label: '12월 28일 월요일', names: ['가람', '나래'], parentUrl: URL });
  assert.ok(late.text.includes('가람') && late.text.includes('나래') && late.text.includes(URL));
  const cur = composeCurriculum({ kidName: '가람', grade: 5, courses: ['만점왕 국어 5-2', '만점왕 수학 5-2'], parentUrl: URL });
  for (const part of ['가람', '5학년', '만점왕 국어 5-2', '만점왕 수학 5-2', URL]) assert.ok(cur.text.includes(part), part);
  assert.ok(composeTest({ parentUrl: URL }).text.includes(URL));
  // 주소를 모르면 주소 줄 없이 만든다.
  assert.ok(!composeNotStarted({ label: 'x', names: ['가람'], parentUrl: '' }).text.includes('undefined'));
});

// ----- sendOnce -----
async function ready({ relay = true } = {}) {
  const env = makeEnv();
  const parent = await setupParent(env);
  if (relay) {
    const res = await call(env, 'PUT', '/api/parent/settings', {
      cookie: parent, body: { mailTo: ['parent@test.invalid'], relayUrl: 'https://script.google.com/macros/s/TEST/exec', relayKey: 'k'.repeat(40) },
    });
    assert.equal(res.status, 200);
  }
  const sent = [];
  const ok = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{"ok":true}'); };
  const logCount = async () => env.DB.prepare('SELECT COUNT(*) AS n FROM mail_log').first('n');
  return { env, parent, sent, ok, logCount };
}

test('받는 주소나 발송 창구가 없으면 보내지 않는다', async () => {
  const { env, sent, ok } = await ready({ relay: false });
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: 1 }, mail, NOW, ok), { sent: false, reason: 'NO_SETUP' });
  assert.equal(sent.length, 0);
});

test('같은 날짜·종류·아이의 메일은 한 번만 간다', async () => {
  const { env, sent, ok, logCount } = await ready();
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: 1 }, mail, NOW, ok), { sent: true });
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: 1 }, mail, NOW, ok), { sent: false, reason: 'DUP' });
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: 2 }, mail, NOW, ok), { sent: true });
  assert.deepEqual(await sendOnce(env, { date: '2026-12-29', kind: 'done', kidId: 1 }, mail, NOW, ok), { sent: true });
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0], { key: 'k'.repeat(40), to: ['parent@test.invalid'], subject: '제목', text: '본문' });
  assert.equal(await logCount(), 3);
});

test('설정에서 끈 메일은 가지 않는다', async () => {
  const { env, parent, sent, ok } = await ready();
  await call(env, 'PUT', '/api/parent/settings', { cookie: parent, body: { mailDone: false, mailEvening: false, mailNotstarted: false } });
  for (const kind of ['done', 'evening', 'notstarted']) {
    assert.deepEqual(await sendOnce(env, { date: DATE, kind, kidId: 0 }, mail, NOW, ok), { sent: false, reason: 'OFF' });
  }
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'curriculum', kidId: 1 }, mail, NOW, ok), { sent: true });
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'test', kidId: 0 }, mail, NOW, ok), { sent: true });
  assert.equal(sent.length, 2);
});

test('발송 창구가 실패하면 기록에 남지 않고, 다시 보낼 수 있다', async () => {
  const { env, ok, logCount } = await ready();
  const bad = async () => new Response('error', { status: 500 });
  const r = await sendOnce(env, { date: DATE, kind: 'done', kidId: 1 }, mail, NOW, bad);
  assert.equal(r.sent, false);
  assert.equal(r.reason, 'RELAY_HTTP_500');
  assert.equal(await logCount(), 0);
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: 1 }, mail, NOW, ok), { sent: true });
});

test('하루 30통을 넘기면 보내지 않는다. 시험 메일은 중복 검사 없이 가지만 한도에는 들어간다', async () => {
  const { env, sent, ok } = await ready();
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'test', kidId: 0 }, mail, NOW, ok), { sent: true });
  for (let i = 1; i <= 27; i += 1) assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: i }, mail, NOW, ok), { sent: true });
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'done', kidId: 99 }, mail, NOW, ok), { sent: false, reason: 'LIMIT' });
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'test', kidId: 0 }, mail, NOW, ok), { sent: false, reason: 'LIMIT' });
  assert.equal(sent.length, 30);
  assert.deepEqual(await sendOnce(env, { date: '2026-12-29', kind: 'done', kidId: 99 }, mail, NOW, ok), { sent: true }); // 다음 날은 다시 보낼 수 있다
});

test('알 수 없는 종류는 보내지 않는다', async () => {
  const { env, sent, ok } = await ready();
  assert.deepEqual(await sendOnce(env, { date: DATE, kind: 'other', kidId: 1 }, mail, NOW, ok), { sent: false, reason: 'BAD_KIND' });
  assert.equal(sent.length, 0);
});
