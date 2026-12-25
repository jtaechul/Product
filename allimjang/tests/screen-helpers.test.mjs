// 화면 코드 가운데 브라우저 없이 확인할 수 있는 것: 시각 글자, 서버 창구의 다시 시도.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doneLabel, finishLabel, lessonLeave, lessonReturn, lessonSeconds, watchLabel } from '../public/dom.js';
import { api } from '../public/api.js';

test('도장 시각: 그날 찍은 것은 시각만, 다른 날 대신 찍은 것은 날짜도 보여 준다', () => {
  // 한국 12월 28일 오후 3:10
  assert.equal(doneLabel({ doneAt: '2026-12-28T06:10:00Z', doneBy: 'kid' }, '2026-12-28'), '오후 3:10에 끝냈습니다');
  assert.equal(doneLabel({ doneAt: '2026-12-28T06:10:00Z', doneBy: 'parent' }, '2026-12-28'), '오후 3:10에 부모가 대신 찍었습니다');
  // 28일 과제를 30일 오전에 부모가 대신 찍은 경우
  assert.equal(doneLabel({ doneAt: '2026-12-30T00:05:00Z', doneBy: 'parent' }, '2026-12-28'), '12월 30일 오전 9:05에 부모가 대신 찍었습니다');
});

test('끝나는 때: 남은 강의와 주간 횟수로 몇 주 뒤 언제쯤 끝나는지 알려 준다', () => {
  assert.equal(finishLabel(50, 5, '2026-12-28'), '약 10주 뒤(3월 8일쯤) 끝납니다');
  assert.equal(finishLabel(10, 5, '2026-12-28'), '약 2주 뒤(1월 11일쯤) 끝납니다');
  assert.equal(finishLabel(3, 5, '2026-12-28'), '약 1주 뒤(1월 4일쯤) 끝납니다');
  assert.equal(finishLabel(0, 5, '2026-12-28'), '');
  assert.equal(finishLabel(10, 0, '2026-12-28'), '');
});

// fetch 를 바꿔 끼워 서버 응답을 흉내 낸다.
function withFetch(responses) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (path, init) => { calls.push([path, init.method]); return responses[Math.min(calls.length, responses.length) - 1](); };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const busy = () => new Response('error code: 1102', { status: 503 });
const okJson = (data) => () => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });

test('로그인처럼 계산이 무거운 요청은 서버가 바빠 실패하면 한 번 더 보낸다', async () => {
  const f = withFetch([busy, okJson({ name: '가람', grade: 5 })]);
  try {
    assert.deepEqual(await api('POST', '/api/kid/login', { loginId: 'garam', password: 'pw12' }), { name: '가람', grade: 5 });
    assert.equal(f.calls.length, 2);
  } finally { f.restore(); }
});

test('두 번 다 실패하면 다시 눌러 달라고 안내한다', async () => {
  const f = withFetch([busy, busy]);
  try {
    await assert.rejects(api('POST', '/api/parent/login', { password: 'x' }), (e) => e.code === 'SERVER_BUSY' && /다시 눌러/.test(e.message));
    assert.equal(f.calls.length, 2);
  } finally { f.restore(); }
});

test('그 밖의 요청과 서버가 답한 오류는 다시 보내지 않는다', async () => {
  const f = withFetch([busy, okJson({})]);
  try {
    await assert.rejects(api('POST', '/api/parent/tasks', { title: 'x' }), (e) => e.code === 'SERVER_ERROR');
    assert.equal(f.calls.length, 1);
  } finally { f.restore(); }
  const wrong = () => new Response(JSON.stringify({ error: { code: 'LOGIN_FAILED', message: '아이디나 비밀번호가 맞지 않아요' } }), { status: 401 });
  const g = withFetch([wrong, okJson({})]);
  try {
    await assert.rejects(api('POST', '/api/kid/login', { loginId: 'garam', password: 'no' }), (e) => e.code === 'LOGIN_FAILED');
    assert.equal(g.calls.length, 1);
  } finally { g.restore(); }
});

// ───────── EBS 강의를 보러 나갔다 온 시간 ─────────

const DAY = '2026-12-25';
const T0 = Date.UTC(2026, 11, 25, 1, 0, 0);
const MIN = 60 * 1000;

test('강의를 보러 나간 적이 없으면 보고 온 시간이 없다', () => {
  assert.equal(lessonSeconds(null, DAY, 7, T0), null);
  assert.equal(lessonSeconds('깨진 글자', DAY, 7, T0), null);
});

test('나갔다 돌아오면 그 사이의 시간이 쌓인다', () => {
  const left = lessonLeave(null, DAY, 7, T0);
  assert.equal(typeof left, 'string');
  assert.equal(lessonSeconds(left, DAY, 7, T0 + 5 * MIN), 300); // 아직 돌아오지 않았어도 지금까지의 시간을 센다
  const back = lessonReturn(left, DAY, T0 + 27 * MIN);
  assert.equal(lessonSeconds(back, DAY, 7, T0 + 90 * MIN), 27 * 60); // 돌아온 뒤에는 더 늘지 않는다
});

test('다시 보러 나가면 앞의 시간에 더해진다', () => {
  let raw = lessonReturn(lessonLeave(null, DAY, 7, T0), DAY, T0 + 10 * MIN);
  raw = lessonReturn(lessonLeave(raw, DAY, 7, T0 + 20 * MIN), DAY, T0 + 35 * MIN);
  assert.equal(lessonSeconds(raw, DAY, 7, T0 + 60 * MIN), 25 * 60);
});

test('나가 있는 동안 한 번 더 눌러도 처음 나간 때부터 센다', () => {
  const raw = lessonLeave(lessonLeave(null, DAY, 7, T0), DAY, 7, T0 + 3 * MIN);
  assert.equal(lessonSeconds(lessonReturn(raw, DAY, T0 + 10 * MIN), DAY, 7, T0 + 10 * MIN), 600);
});

test('강의마다 따로 세고, 돌아오면 나가 있던 강의만 더한다', () => {
  let raw = lessonReturn(lessonLeave(null, DAY, 7, T0), DAY, T0 + 10 * MIN);
  raw = lessonReturn(lessonLeave(raw, DAY, 9, T0 + 10 * MIN), DAY, T0 + 40 * MIN);
  assert.equal(lessonSeconds(raw, DAY, 7, T0 + 50 * MIN), 600);
  assert.equal(lessonSeconds(raw, DAY, 9, T0 + 50 * MIN), 1800);
});

test('날이 바뀌면 어제 기록은 잊는다', () => {
  const yesterday = lessonReturn(lessonLeave(null, DAY, 7, T0), DAY, T0 + 10 * MIN);
  assert.equal(lessonSeconds(yesterday, '2026-12-26', 7, T0), null);
  assert.equal(lessonSeconds(lessonLeave(yesterday, '2026-12-26', 9, T0), '2026-12-26', 7, T0), null);
});

test('시계가 거꾸로 가거나 너무 오래 나가 있었으면 0초에서 3시간 사이로 자른다', () => {
  const left = lessonLeave(null, DAY, 7, T0);
  assert.equal(lessonSeconds(lessonReturn(left, DAY, T0 - 5 * MIN), DAY, 7, T0), 0);
  assert.equal(lessonSeconds(lessonReturn(left, DAY, T0 + 600 * MIN), DAY, 7, T0), 3 * 3600);
});

test('저장소에 엉뚱한 값이 들어 있으면 버린다', () => {
  assert.equal(lessonSeconds('{"date":"2026-12-25","items":{"7":{"sec":"많이","leftAt":null}}}', DAY, 7, T0), null);
  assert.equal(lessonSeconds('{"date":"2026-12-25","items":[1,2]}', DAY, 7, T0), null);
  assert.equal(lessonSeconds('{"date":"2026-12-25","items":{"7":{"sec":-4,"leftAt":"x"}}}', DAY, 7, T0), null);
  assert.equal(lessonSeconds('{"date":"2026-12-25","items":{"x":{"sec":5,"leftAt":null},"7":{"sec":5,"leftAt":null}}}', DAY, 7, T0), 5);
});

test('보고 온 시간을 읽기 쉬운 말로 바꾼다', () => {
  assert.equal(watchLabel(0), '1분이 안 돼요');
  assert.equal(watchLabel(59), '1분이 안 돼요');
  assert.equal(watchLabel(60), '약 1분');
  assert.equal(watchLabel(27 * 60 + 20), '약 27분');
  assert.equal(watchLabel(3600), '약 1시간');
  assert.equal(watchLabel(3600 + 12 * 60), '약 1시간 12분');
  assert.equal(watchLabel(null), '');
});
