import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStreak } from '../src/streak.js';

const d = (date, total, done) => ({ date, total, done });

test('쉬는 날은 연속을 끊지 않는다', () => {
  const r = computeStreak([d('2026-12-24', 3, 3), d('2026-12-25', 0, 0), d('2026-12-26', 3, 3), d('2026-12-27', 2, 2), d('2026-12-28', 3, 1)], '2026-12-28');
  assert.equal(r.count, 3);
  assert.deepEqual(r.recent.map((x) => x.state), ['full', 'rest', 'full', 'full', 'today']);
  assert.deepEqual(r.recent.map((x) => x.date), ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']);
});

test('못 채운 날에서 끊긴다', () => {
  const r = computeStreak([d('2026-12-24', 3, 3), d('2026-12-25', 3, 2), d('2026-12-26', 3, 3), d('2026-12-27', 2, 2), d('2026-12-28', 3, 0)], '2026-12-28');
  assert.equal(r.count, 2);
  assert.deepEqual(r.recent.map((x) => x.state), ['full', 'partial', 'full', 'full', 'today']);
});

test('오늘을 다 끝내면 하루가 더해지고 오늘도 도장으로 보인다', () => {
  const r = computeStreak([d('2026-12-26', 3, 3), d('2026-12-27', 2, 2), d('2026-12-28', 3, 3)], '2026-12-28');
  assert.equal(r.count, 3);
  assert.equal(r.recent[4].state, 'full');
});

test('어제를 못 채웠으면 오늘 다 해도 1일이다', () => {
  assert.equal(computeStreak([d('2026-12-27', 2, 1), d('2026-12-28', 3, 3)], '2026-12-28').count, 1);
  assert.equal(computeStreak([d('2026-12-27', 2, 1), d('2026-12-28', 3, 2)], '2026-12-28').count, 0);
});

test('기록이 없는 날은 쉬는 날로 보고, 기록이 하나도 없으면 0일이다', () => {
  const r = computeStreak([d('2026-12-24', 1, 1), d('2026-12-28', 2, 0)], '2026-12-28');
  assert.equal(r.count, 1);
  assert.deepEqual(r.recent.map((x) => x.state), ['full', 'rest', 'rest', 'rest', 'today']);
  assert.equal(computeStreak([], '2026-12-28').count, 0);
});

test('오늘 과제가 없으면 오늘은 쉬는 날이고 연속은 그대로다', () => {
  const r = computeStreak([d('2026-12-27', 2, 2), d('2026-12-28', 0, 0)], '2026-12-28');
  assert.equal(r.count, 1);
  assert.equal(r.recent[4].state, 'rest');
});
