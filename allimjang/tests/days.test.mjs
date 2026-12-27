import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, signupKid, addTask, kidIdOf } from './helpers/env.mjs';

const MON = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const TUE = new Date('2026-12-29T01:00:00Z');
const D1 = '2026-12-28'; const D2 = '2026-12-29';

// 아이 한 명과 과제들을 만들어 두고, 그 아이로 API를 부르는 함수들을 돌려준다.
async function setup(tasks, { loginId = 'garam', name = '가람', grade = 5, env = makeEnv() } = {}) {
  const cookie = await signupKid(env, { loginId, name });
  const kidId = await kidIdOf(env, loginId);
  if (grade) await env.DB.prepare('UPDATE kids SET grade = ? WHERE id = ?').bind(grade, kidId).run();
  for (const t of tasks) await addTask(env, kidId, t);
  const api = (method, path, body, now) => call(env, method, path, { cookie, body, now });
  const today = async (now) => (await api('GET', '/api/kid/today', undefined, now)).json();
  return { env, cookie, kidId, api, today };
}
const check = { title: '일기 쓰기', proof: 'check' };
const note = { title: '책 읽기', proof: 'note' };
const pages = { kind: 'progress', title: '수학 문제집', proof: 'check', unit: '쪽', base_start: 12, per_day: 4, last_no: 30 };

test('오늘 화면에는 날짜, 이름, 학년, 과제, 연속 도장이 들어 있다', async () => {
  const { today } = await setup([check, pages]);
  const t = await today(MON);
  assert.equal(t.date, D1); assert.equal(t.label, '12월 28일 월요일');
  assert.equal(t.name, '가람'); assert.equal(t.grade, 5); assert.equal(t.status, 'open');
  assert.deepEqual(t.items.map((i) => i.title), ['일기 쓰기', '수학 문제집 12~15쪽']);
  assert.deepEqual(Object.keys(t.items[0]).sort(), ['done', 'doneAt', 'hasPhoto', 'id', 'kind', 'lecture', 'link', 'note', 'proof', 'quiz', 'subject', 'title', 'watchSec']);
  assert.equal(t.streak.count, 0); assert.equal(t.streak.recent.length, 5);
});

test('today를 두 번 불러도 항목은 한 벌이다', async () => {
  const { env, today } = await setup([check, pages]);
  const a = await today(MON); const b = await today(MON);
  assert.deepEqual(a.items.map((i) => i.id), b.items.map((i) => i.id));
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM day_items').first()).n, 2);
});

test('체크 과제는 누르면 바로 도장이 찍히고 시각이 남는다', async () => {
  const { api, today } = await setup([check]);
  const [item] = (await today(MON)).items;
  const r = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1 }, MON);
  assert.equal(r.status, 200);
  const after = (await today(MON)).items[0];
  assert.equal(after.done, true); assert.equal(after.doneAt, MON.toISOString());
});

test('소감 과제는 글이 있어야 도장이 찍히고 200자를 넘으면 거절한다', async () => {
  const { api, today } = await setup([note]);
  const [item] = (await today(MON)).items;
  const none = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1 }, MON);
  assert.equal(none.status, 400); assert.equal((await none.json()).error.code, 'PROOF_REQUIRED');
  const blank = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '   ' }, MON);
  assert.equal((await blank.json()).error.code, 'PROOF_REQUIRED');
  const long = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '가'.repeat(201) }, MON);
  assert.equal(long.status, 400); assert.equal((await long.json()).error.code, 'BAD_INPUT');
  assert.equal((await today(MON)).items[0].done, false);
  const ok = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '흥부가 착해서 좋았다' }, MON);
  assert.equal(ok.status, 200);
  assert.equal((await today(MON)).items[0].note, '흥부가 착해서 좋았다');
});

test('1~2학년의 소감은 세 문장 중 하나만 받는다', async () => {
  const { api, today } = await setup([note], { grade: 1 });
  const [item] = (await today(MON)).items;
  const free = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '내 마음대로 쓴 글' }, MON);
  assert.equal(free.status, 400);
  const ok = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '재미있었어요' }, MON);
  assert.equal(ok.status, 200);
});

test('같은 도장 요청이 두 번 와도 진도는 한 번만 넘어간다', async () => {
  const { api, today, env } = await setup([pages]);
  const [item] = (await today(MON)).items;
  const a = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1 }, MON);
  const b = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1 }, new Date(MON.getTime() + 5000));
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal((await env.DB.prepare('SELECT done_at FROM day_items WHERE id = ?').bind(item.id).first()).done_at, MON.toISOString());
  assert.deepEqual((await today(TUE)).items.map((i) => i.title), ['수학 문제집 16~19쪽']);
});

test('안 한 날은 다음 날 같은 쪽이 다시 나온다', async () => {
  const { today } = await setup([pages]);
  await today(MON);
  assert.deepEqual((await today(TUE)).items.map((i) => i.title), ['수학 문제집 12~15쪽']);
});

test('알리기 전에는 취소할 수 있고, 알린 뒤에는 도장도 취소도 DAY_LOCKED다', async () => {
  const { api, today } = await setup([check, note]);
  const [a, b] = (await today(MON)).items;
  await api('POST', `/api/kid/items/${a.id}/done`, { date: D1 }, MON);
  const undo = await api('POST', `/api/kid/items/${a.id}/undo`, { date: D1 }, MON);
  assert.equal(undo.status, 200);
  assert.equal((await today(MON)).items[0].done, false);
  await api('POST', `/api/kid/items/${a.id}/done`, { date: D1 }, MON);
  await api('POST', `/api/kid/items/${b.id}/done`, { date: D1, note: '재미있었다' }, MON);
  const rep = await api('POST', '/api/kid/report', { date: D1 }, MON);
  assert.equal(rep.status, 200);
  assert.equal((await today(MON)).status, 'reported');
  const lockedUndo = await api('POST', `/api/kid/items/${a.id}/undo`, { date: D1 }, MON);
  assert.equal(lockedUndo.status, 409); assert.equal((await lockedUndo.json()).error.code, 'DAY_LOCKED');
  assert.equal((await today(MON)).items[0].done, true);
});

test('알리기는 두 번 눌러도 한 번 알린 것과 같다', async () => {
  const { api, today, env } = await setup([check]);
  const [a] = (await today(MON)).items;
  await api('POST', `/api/kid/items/${a.id}/done`, { date: D1 }, MON);
  const r1 = await api('POST', '/api/kid/report', { date: D1 }, MON);
  const r2 = await api('POST', '/api/kid/report', { date: D1 }, new Date(MON.getTime() + 60000));
  assert.equal(r1.status, 200); assert.equal(r2.status, 200);
  assert.equal((await env.DB.prepare('SELECT reported_at FROM days').first()).reported_at, MON.toISOString());
});

test('남은 과제가 있으면 알릴 수 없다', async () => {
  const { api, today } = await setup([check, note]);
  const [a] = (await today(MON)).items;
  await api('POST', `/api/kid/items/${a.id}/done`, { date: D1 }, MON);
  const r = await api('POST', '/api/kid/report', { date: D1 }, MON);
  assert.equal(r.status, 409); assert.equal((await r.json()).error.code, 'NOT_ALL_DONE');
});

test('어제 화면에서 온 요청은 DAY_CHANGED이고 어제 기록은 바뀌지 않는다', async () => {
  const { api, today, env } = await setup([check]);
  const [item] = (await today(MON)).items;
  const stale = await api('POST', `/api/kid/items/${item.id}/done`, { date: D1 }, TUE);
  assert.equal(stale.status, 409); assert.equal((await stale.json()).error.code, 'DAY_CHANGED');
  const sneaky = await api('POST', `/api/kid/items/${item.id}/done`, { date: D2 }, TUE); // 날짜만 오늘로 바꿔 보내도 안 된다
  assert.equal(sneaky.status, 409); assert.equal((await sneaky.json()).error.code, 'DAY_CHANGED');
  const rep = await api('POST', '/api/kid/report', { date: D1 }, TUE);
  assert.equal((await rep.json()).error.code, 'DAY_CHANGED');
  assert.equal((await env.DB.prepare('SELECT done_at FROM day_items WHERE id = ?').bind(item.id).first()).done_at, null);
});

test('날짜가 없거나 모양이 틀린 요청은 400이다', async () => {
  const { api, today } = await setup([check]);
  const [item] = (await today(MON)).items;
  assert.equal((await api('POST', `/api/kid/items/${item.id}/done`, {}, MON)).status, 400);
  assert.equal((await api('POST', `/api/kid/items/${item.id}/done`, { date: 'today' }, MON)).status, 400);
});

test('다른 아이의 항목 번호로는 NOT_FOUND다', async () => {
  const a = await setup([check]);
  const b = await setup([check], { loginId: 'narae', name: '나래', env: a.env });
  const [mine] = (await a.today(MON)).items;
  await b.today(MON);
  for (const action of ['done', 'undo']) {
    const r = await b.api('POST', `/api/kid/items/${mine.id}/${action}`, { date: D1 }, MON);
    assert.equal(r.status, 404); assert.equal((await r.json()).error.code, 'NOT_FOUND');
  }
  assert.equal((await a.today(MON)).items[0].done, false);
  assert.equal((await b.api('POST', '/api/kid/items/99999/done', { date: D1 }, MON)).status, 404);
});

test('과제가 없는 날은 items가 비고 알리기는 NO_TASKS다', async () => {
  const { api, today } = await setup([{ ...check, weekdays: '2' }]); // 화요일에만 하는 과제
  const t = await today(MON);
  assert.deepEqual(t.items, []);
  const r = await api('POST', '/api/kid/report', { date: D1 }, MON);
  assert.equal(r.status, 409); assert.equal((await r.json()).error.code, 'NO_TASKS');
});

test('모두 끝내면 연속 도장이 1일이 되고, 다음 날에도 이어진다', async () => {
  const { api, today } = await setup([check]);
  const [a] = (await today(MON)).items;
  await api('POST', `/api/kid/items/${a.id}/done`, { date: D1 }, MON);
  assert.equal((await today(MON)).streak.count, 1);
  const t2 = await today(TUE);
  assert.equal(t2.streak.count, 1);
  assert.deepEqual(t2.streak.recent.slice(3).map((x) => x.state), ['full', 'today']);
});

test('로그인하지 않으면 오늘 화면과 도장 모두 401이다', async () => {
  const env = makeEnv();
  assert.equal((await call(env, 'GET', '/api/kid/today')).status, 401);
  assert.equal((await call(env, 'POST', '/api/kid/items/1/done', { body: { date: D1 } })).status, 401);
  assert.equal((await call(env, 'POST', '/api/kid/report', { body: { date: D1 } })).status, 401);
});

test('도장이 찍힌 뒤 과제가 바뀌어 다시 계산해도 찍힌 항목은 남고 안 한 항목만 바뀐다', async () => {
  const { api, today, env, kidId } = await setup([check, pages]);
  const { replanOpenItems } = await import('../src/days.js');
  const [a] = (await today(MON)).items;
  await api('POST', `/api/kid/items/${a.id}/done`, { date: D1 }, MON);
  await env.DB.prepare("UPDATE tasks SET title = '일기 두 쪽 쓰기' WHERE title = '일기 쓰기'").run();
  await env.DB.prepare("UPDATE tasks SET per_day = 2 WHERE kind = 'progress'").run();
  await replanOpenItems(env, kidId, D1);
  const t = await today(MON);
  assert.deepEqual(t.items.map((i) => [i.title, i.done]), [['일기 쓰기', true], ['수학 문제집 12~13쪽', false]]);
});

test('소감 과제가 아닌 항목에 딸려 온 글은 저장하지 않는다', async () => {
  const { api, today } = await setup([check]);
  const [item] = (await today(MON)).items;
  await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '끼워 넣은 글' }, MON);
  const after = (await today(MON)).items[0];
  assert.equal(after.done, true); assert.equal(after.note, null);
});

// ───────── EBS 수업 카드: 강의 이름과 보고 온 시간 ─────────

const ebs = { kind: 'ebs', title: '만점왕 국어 1-2', subject: '국어', proof: 'note', base_start: 7, per_day: 1, last_no: 48, course_id: '100006226' };

test('EBS 과제에는 강좌 이름, 몇 강인지, 선생님, 강의 이름이 함께 온다', async () => {
  const { today } = await setup([ebs, check]);
  const t = await today(MON);
  assert.deepEqual(t.items[0].lecture, {
    course: '만점왕 국어 1-2', no: '7강', teacher: '전해은', parts: [{ find: '07강', name: '2. 낱말을 정확하게 읽어요(1)' }],
  });
  assert.equal(t.items[1].lecture, null);
});

test('하루에 두 강을 보는 과제는 두 강의 이름이 모두 온다', async () => {
  const { today } = await setup([{ ...ebs, per_day: 2 }]);
  const { lecture } = (await today(MON)).items[0];
  assert.equal(lecture.no, '7~8강');
  assert.deepEqual(lecture.parts.map((p) => p.find), ['07강', '08강']);
});

test('자료에 없는 강좌는 이름과 선생님 없이 강좌와 번호만 온다', async () => {
  const { today } = await setup([{ ...ebs, title: '다른 강좌', course_id: '123' }]);
  assert.deepEqual((await today(MON)).items[0].lecture, { course: '다른 강좌', no: '7강', teacher: '', parts: [] });
});

test('EBS 강의를 보고 온 시간은 도장과 함께 남고, 도장을 지우면 함께 지워진다', async () => {
  const { api, today } = await setup([ebs]);
  const [item] = (await today(MON)).items;
  assert.equal(item.watchSec, null);
  const r = await (await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '재미있었다', awaySec: 1620 }, MON)).json();
  assert.equal(r.item.watchSec, 1620);
  assert.equal((await today(MON)).items[0].watchSec, 1620);
  await api('POST', `/api/kid/items/${item.id}/undo`, { date: D1 }, MON);
  assert.equal((await today(MON)).items[0].watchSec, null);
});

test('보고 온 시간은 0초에서 6시간 사이의 정수만 남긴다', async () => {
  for (const [sent, kept] of [[-5, null], ['900', null], [12.7, 12], [999999, 21600], [undefined, null], [0, 0]]) {
    const { api, today } = await setup([ebs]);
    const [item] = (await today(MON)).items;
    const r = await (await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '재미있었다', awaySec: sent }, MON)).json();
    assert.equal(r.item.watchSec, kept, `보낸 값 ${sent}`);
  }
});

test('EBS가 아닌 과제에는 보고 온 시간을 남기지 않는다', async () => {
  const { api, today } = await setup([note]);
  const [item] = (await today(MON)).items;
  const r = await (await api('POST', `/api/kid/items/${item.id}/done`, { date: D1, note: '재미있었다', awaySec: 600 }, MON)).json();
  assert.equal(r.item.watchSec, null);
});
