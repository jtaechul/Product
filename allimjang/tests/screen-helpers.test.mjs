// 화면 코드 가운데 브라우저 없이 확인할 수 있는 것: 시각 글자, 서버 창구의 다시 시도.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doneLabel, finishLabel, openedLectures, withOpenedLecture } from '../public/dom.js';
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

test('오늘 연 EBS 강의를 기억한다(기기 저장소의 글자를 읽고 쓴다)', () => {
  const day = '2026-12-25';
  assert.deepEqual(openedLectures(null, day), []);
  assert.deepEqual(openedLectures('깨진 글자', day), []);
  const one = withOpenedLecture(null, day, 7);
  assert.equal(one, '{"date":"2026-12-25","ids":[7]}');
  assert.deepEqual(openedLectures(one, day), [7]);
  assert.deepEqual(openedLectures(withOpenedLecture(withOpenedLecture(one, day, 7), day, 9), day), [7, 9]); // 같은 것은 한 번만
});

test('날이 바뀌면 어제 연 강의는 잊는다', () => {
  const yesterday = withOpenedLecture(null, '2026-12-25', 7);
  assert.deepEqual(openedLectures(yesterday, '2026-12-26'), []);
  assert.deepEqual(openedLectures(withOpenedLecture(yesterday, '2026-12-26', 9), '2026-12-26'), [9]);
});

test('저장소에 엉뚱한 값이 들어 있어도 번호만 남긴다', () => {
  assert.deepEqual(openedLectures('{"date":"2026-12-25","ids":[3,"x",null,4.5,-1,8]}', '2026-12-25'), [3, 8]);
  assert.deepEqual(openedLectures('{"date":"2026-12-25","ids":"7"}', '2026-12-25'), []);
  assert.deepEqual(openedLectures('[1,2]', '2026-12-25'), []);
});
