import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planDay, progressOf, isFinished } from '../src/planner.js';

const SET = '2026-12-01T00:00:00.000Z';
const math = { id: 1, kind: 'progress', title: '수학 문제집', subject: '수학', weekdays: '1,2,3,4,5', proof: 'photo',
  unit: '쪽', base_start: 12, per_day: 4, last_no: 30, course_id: null, base_set_at: SET, active: 1, sort: 1 };
const diary = { id: 2, kind: 'plain', title: '일기 쓰기', subject: '국어', weekdays: '1,2,3,4,5,6,7', proof: 'check',
  unit: null, base_start: null, per_day: null, last_no: null, course_id: null, base_set_at: SET, active: 1, sort: 2 };
const ebs = { id: 3, kind: 'ebs', title: '만점왕 국어 5-2', subject: '국어', weekdays: '1,3', proof: 'note',
  unit: '강', base_start: 1, per_day: 1, last_no: 50, course_id: '100007264', base_set_at: SET, active: 1, sort: 3 };
const done = (task_id, no_to, done_at = '2026-12-28T03:00:00.000Z') => ({ task_id, no_to, done_at });
const plan = (over = {}) => planDay({ date: '2026-12-28', tasks: [math], skips: [], doneItems: [], vacation: null, ...over });
const MON = '2026-12-28'; const SAT = '2027-01-02';

test('처음에는 시작 쪽부터 하루 분량만큼 나온다', () => {
  const [it] = plan();
  assert.equal(it.title, '수학 문제집 12~15쪽');
  assert.equal(it.no_from, 12); assert.equal(it.no_to, 15);
  assert.equal(it.task_id, 1); assert.equal(it.kind, 'progress'); assert.equal(it.proof, 'photo'); assert.equal(it.link, null);
});

test('끝내면 다음 쪽, 안 한 날은 같은 쪽이 다시 나온다', () => {
  assert.equal(plan({ doneItems: [done(1, 15)] })[0].title, '수학 문제집 16~19쪽');
  assert.equal(plan({ date: '2026-12-29' })[0].title, '수학 문제집 12~15쪽');
});

test('마지막 쪽에서 범위가 잘리고, 다 끝내면 배정에서 빠진다', () => {
  assert.equal(plan({ doneItems: [done(1, 27)] })[0].title, '수학 문제집 28~30쪽');
  assert.equal(plan({ doneItems: [done(1, 29)] })[0].title, '수학 문제집 30쪽');
  assert.deepEqual(plan({ doneItems: [done(1, 30)] }), []);
  assert.equal(isFinished(math, [done(1, 30)]), true);
  assert.equal(isFinished(math, [done(1, 29)]), false);
  assert.equal(isFinished({ ...math, last_no: null }, [done(1, 999)]), false);
});

test('부모가 현재 쪽을 고치면 그 뒤 기록만 센다', () => {
  const moved = { ...math, base_start: 40, last_no: 80, base_set_at: '2026-12-28T05:00:00.000Z' };
  assert.equal(progressOf(moved, [done(1, 19, '2026-12-28T03:00:00.000Z')]), 39);
  assert.equal(planDay({ date: MON, tasks: [moved], skips: [], doneItems: [done(1, 19)], vacation: null })[0].title, '수학 문제집 40~43쪽');
  assert.equal(progressOf(moved, [done(1, 43, '2026-12-28T06:00:00.000Z')]), 43);
});

test('진도는 다른 과제의 기록이나 순서에 흔들리지 않는다', () => {
  assert.equal(progressOf(math, [done(1, 19), done(1, 15), done(3, 40)]), 19);
  assert.equal(progressOf(math, []), 11);
});

test('요일이 아니거나 건너뛰는 날이면 빠진다', () => {
  assert.deepEqual(plan({ date: SAT }), []);
  assert.deepEqual(plan({ tasks: [math, diary], skips: [{ task_id: 1, date: MON }] }).map((i) => i.task_id), [2]);
  assert.deepEqual(plan({ tasks: [math, diary], skips: [{ task_id: null, date: MON }] }), []);
  assert.equal(plan({ tasks: [math, diary], skips: [{ task_id: null, date: '2026-12-29' }] }).length, 2);
});

test('꺼 둔 과제는 나오지 않는다', () => {
  assert.deepEqual(plan({ tasks: [{ ...math, active: 0 }] }), []);
});

test('방학 기간 밖이면 과제가 없고, 기간이 비어 있으면 매일 배정한다', () => {
  assert.deepEqual(plan({ vacation: { start: '2026-12-29', end: '2027-01-31' } }), []);
  assert.deepEqual(plan({ vacation: { start: '2026-12-01', end: '2026-12-27' } }), []);
  assert.equal(plan({ vacation: { start: '2026-12-28', end: '2026-12-28' } }).length, 1);
  assert.equal(plan({ vacation: null }).length, 1);
  assert.equal(plan({ vacation: { start: '', end: '' } }).length, 1);
  assert.equal(plan({ vacation: { start: '2026-12-01', end: '' } }).length, 1);
});

test('일반 과제는 이름 그대로 나오고 번호가 없다', () => {
  const [it] = plan({ tasks: [diary] });
  assert.equal(it.title, '일기 쓰기'); assert.equal(it.no_from, null); assert.equal(it.no_to, null); assert.equal(it.proof, 'check');
});

test('EBS 과제는 강 번호와 EBS 주소가 붙고 소감 인증이다', () => {
  const [it] = plan({ tasks: [{ ...ebs, proof: 'check' }], doneItems: [done(3, 2)] });
  assert.equal(it.title, '만점왕 국어 5-2 3강');
  assert.equal(it.link, 'https://primary.ebs.co.kr/course/view?courseId=100007264');
  assert.equal(it.proof, 'note'); assert.equal(it.kind, 'ebs');
});

test('강좌 번호가 숫자가 아니면 주소를 만들지 않는다', () => {
  assert.equal(plan({ tasks: [{ ...ebs, course_id: '1&x=javascript:alert(1)' }] })[0].link, null);
});

test('과제는 정한 순서대로 나온다', () => {
  const items = plan({ tasks: [ebs, diary, math] });
  assert.deepEqual(items.map((i) => i.task_id), [1, 2, 3]);
  assert.deepEqual(items.map((i) => i.sort), [1, 2, 3]);
});
