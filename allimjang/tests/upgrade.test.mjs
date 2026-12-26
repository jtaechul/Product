// 이미 쓰고 있는 자료를 새 규칙에 맞추는 일(한 번만 실행된다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, setupParent, signupKid, kidIdOf, addTask } from './helpers/env.mjs';

const SAT = new Date('2026-12-26T02:00:00Z'); // 한국 12월 26일(토) 11시
const SUN = new Date('2026-12-27T02:00:00Z');
const ebs = (course_id, title, weekdays, extra = {}) => ({ kind: 'ebs', title, subject: '국어', proof: 'note', unit: '강', base_start: 1, per_day: 1, last_no: 48, course_id, weekdays, ...extra });

// 예전 판이 만들어 둔 자료처럼, 주말 표시가 없는 상태로 되돌린다.
async function oldHome(tasks) {
  const env = makeEnv();
  const parent = await setupParent(env);
  const kid = await signupKid(env);
  const kidId = await kidIdOf(env, 'garam');
  await env.DB.prepare('UPDATE kids SET grade = 1 WHERE id = ?').bind(kidId).run();
  for (const t of tasks) await addTask(env, kidId, t);
  await env.DB.exec("DELETE FROM settings WHERE key = 'weekend_plan'");
  const next = { ...env, DB: env.DB.reopen() }; // 새로 배포된 워커가 같은 자료를 여는 상황
  const today = async (now) => (await call(next, 'GET', '/api/kid/today', { cookie: kid, now })).json();
  const days = async () => (await next.DB.prepare("SELECT course_id, weekdays, active FROM tasks WHERE kind = 'ebs' ORDER BY id").all()).results;
  return { env: next, parent, kid, kidId, today, days };
}

test('예전 자동 배정(월~금, 하루 1개)은 새 기본 분량으로 바뀌고 토요일에도 과제가 나온다', async () => {
  const { today, days, env, kidId } = await oldHome([
    ebs('100006226', '만점왕 국어 1-2', '1,5'), ebs('100005135', '만점왕 수학 1-2', '2,4'), ebs('100006140', '겨울방학생활 1학년', '3', { last_no: 10 }),
  ]);
  // 토요일 기록이 과제 없이 이미 열려 있던 경우에도 오늘 과제가 채워진다.
  await env.DB.prepare("INSERT INTO days (kid_id, date, status) VALUES (?, '2026-12-26', 'open')").bind(kidId).run();
  assert.equal((await today(SAT)).items.length, 2);
  assert.equal((await today(SUN)).items.length, 2);
  const rows = await days();
  assert.equal(rows.length, 3); // 강좌가 새로 생기거나 멈추지 않는다
  assert.ok(rows.every((r) => r.active === 1));
  for (const d of ['1', '2', '3', '4', '5']) assert.equal(rows.filter((r) => r.weekdays.includes(d)).length, 3, `${d}요일`);
});

test('부모가 강좌를 바꿔 넣은 아이는 강좌와 평일은 그대로 두고 주말만 더한다', async () => {
  const { days } = await oldHome([ebs('100007264', '만점왕 국어 5-2', '1,3,5'), ebs('100006226', '만점왕 국어 1-2', '1,3'), ebs('100005135', '만점왕 수학 1-2', '1')])
    .then(async (h) => { await h.today(SAT); return h; });
  const rows = await days();
  assert.deepEqual(rows.map((r) => r.weekdays.split(',').filter((d) => d <= '5').join(',')), ['1,3,5', '1,3', '1']);
  // 평일에 가장 많은 날이 3개이므로 주말은 2개씩
  for (const d of ['6', '7']) assert.equal(rows.filter((r) => r.weekdays.split(',').includes(d)).length, 2, `${d}요일`);
});

test('이미 주말에 하고 있거나 EBS 과제가 없는 아이는 건드리지 않고, 한 번 옮긴 뒤에는 다시 하지 않는다', async () => {
  const h = await oldHome([ebs('100006226', '만점왕 국어 1-2', '6')]);
  await h.today(SAT);
  assert.deepEqual((await h.days()).map((r) => r.weekdays), ['6']);
  // 옮긴 뒤 부모가 주말을 빼면 그대로 둔다.
  await h.env.DB.prepare("UPDATE tasks SET weekdays = '1,2'").run();
  await call({ ...h.env, DB: h.env.DB.reopen() }, 'GET', '/api/kid/today', { cookie: h.kid, now: SUN });
  assert.deepEqual((await h.days()).map((r) => r.weekdays), ['1,2']);
  const none = await oldHome([]);
  await none.today(SAT);
  assert.deepEqual(await none.days(), []);
});
