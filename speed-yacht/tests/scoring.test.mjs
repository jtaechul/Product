// 실행: node --test speed-yacht/tests/scoring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreFor, totals, scoreMoves, previewScores, MAX_SCORE, BONUS_AT, BONUS, CATEGORIES } from '../js/scoring.js';

test('윗줄 칸: 해당 눈만 더하기', () => {
  assert.equal(scoreFor('ones', [1, 1, 1, 2, 3]), 3);
  assert.equal(scoreFor('sixes', [6, 6, 6, 6, 6]), 30);
  assert.equal(scoreFor('fours', [1, 2, 3, 5, 6]), 0);
});

test('3개 + 2개: 5개 모두 더하기, 같은 눈 5개도 인정', () => {
  assert.equal(scoreFor('fullHouse', [5, 5, 5, 2, 2]), 19);
  assert.equal(scoreFor('fullHouse', [6, 6, 6, 5, 5]), 28);
  assert.equal(scoreFor('fullHouse', [4, 4, 4, 4, 4]), 20);
  assert.equal(scoreFor('fullHouse', [2, 2, 2, 2, 5]), 0);
  assert.equal(scoreFor('fullHouse', [1, 1, 2, 2, 3]), 0);
});

test('같은 눈 4개: 4개 이상이면 5개 모두 더하기', () => {
  assert.equal(scoreFor('fourKind', [6, 6, 6, 6, 2]), 26);
  assert.equal(scoreFor('fourKind', [2, 2, 2, 2, 5]), 13);
  assert.equal(scoreFor('fourKind', [3, 3, 3, 3, 3]), 15);
  assert.equal(scoreFor('fourKind', [3, 3, 3, 5, 5]), 0);
});

test('4개 연속: 이어지는 눈 4개면 15점', () => {
  assert.equal(scoreFor('smallStraight', [1, 2, 3, 4, 6]), 15);
  assert.equal(scoreFor('smallStraight', [5, 4, 3, 2, 2]), 15);
  assert.equal(scoreFor('smallStraight', [3, 4, 5, 6, 1]), 15);
  assert.equal(scoreFor('smallStraight', [1, 2, 3, 4, 5]), 15); // 5개 연속도 4개 연속을 포함
  assert.equal(scoreFor('smallStraight', [1, 2, 3, 5, 6]), 0);
  assert.equal(scoreFor('smallStraight', [1, 1, 2, 3, 3]), 0);
});

test('5개 연속: 1~5 또는 2~6이면 30점', () => {
  assert.equal(scoreFor('largeStraight', [5, 4, 3, 2, 1]), 30);
  assert.equal(scoreFor('largeStraight', [6, 5, 4, 3, 2]), 30);
  assert.equal(scoreFor('largeStraight', [1, 2, 3, 4, 6]), 0);
  assert.equal(scoreFor('largeStraight', [2, 3, 4, 5, 5]), 0);
});

test('자유: 5개 합', () => {
  assert.equal(scoreFor('choice', [1, 1, 1, 1, 1]), 5);
  assert.equal(scoreFor('choice', [6, 6, 6, 6, 6]), 30);
});

test('야추: 같은 눈 5개만 50점', () => {
  assert.equal(scoreFor('yacht', [1, 1, 1, 1, 1]), 50);
  assert.equal(scoreFor('yacht', [1, 1, 1, 1, 2]), 0);
});

test('윗줄 보너스: 1~6 칸 합이 63 이상이면 +35', () => {
  const at63 = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 };
  assert.deepEqual(totals(at63), { total: 98, filled: 6, upper: 63, bonus: 35 });
  const at62 = { ...at63, ones: 2 };
  assert.deepEqual(totals(at62), { total: 62, filled: 6, upper: 62, bonus: 0 });
  // 아랫줄 점수는 보너스 기준에 들어가지 않는다
  assert.deepEqual(totals({ ones: 2, choice: 30, yacht: 50 }), { total: 82, filled: 3, upper: 2, bonus: 0 });
  assert.equal(BONUS_AT, 63);
  assert.equal(BONUS, 35);
});

test('이론 최대 점수 = 325', () => {
  const best = {
    ones: [1, 1, 1, 1, 1], twos: [2, 2, 2, 2, 2], threes: [3, 3, 3, 3, 3],
    fours: [4, 4, 4, 4, 4], fives: [5, 5, 5, 5, 5], sixes: [6, 6, 6, 6, 6],
    choice: [6, 6, 6, 6, 6], fourKind: [6, 6, 6, 6, 6], fullHouse: [6, 6, 6, 6, 6],
    smallStraight: [1, 2, 3, 4, 5], largeStraight: [2, 3, 4, 5, 6], yacht: [6, 6, 6, 6, 6],
  };
  const r = scoreMoves(Object.entries(best).map(([c, d]) => ({ c, d })));
  assert.equal(r.total, 325);
  assert.equal(MAX_SCORE, 325);
  assert.equal(r.filled, 12);
});

test('도움말 예시 점수가 실제 계산과 일치', () => {
  for (const c of CATEGORIES) assert.equal(scoreFor(c.key, c.example), c.exampleScore, c.key);
});

test('잘못된 입력은 거부', () => {
  assert.throws(() => scoreFor('yacht', [1, 2, 3, 4]));
  assert.throws(() => scoreFor('yacht', [0, 2, 3, 4, 5]));
  assert.throws(() => scoreFor('yacht', [7, 2, 3, 4, 5]));
  assert.throws(() => scoreMoves([{ c: 'ones', d: [1, 1, 1, 1, 1] }, { c: 'ones', d: [1, 1, 1, 1, 1] }]));
  assert.throws(() => scoreMoves([{ c: 'bogus', d: [1, 1, 1, 1, 1] }]));
});

test('미리보기는 이미 쓴 칸을 제외', () => {
  const p = previewScores([3, 3, 3, 5, 5], { fullHouse: 19 });
  assert.equal(Object.keys(p).length, CATEGORIES.length - 1);
  assert.equal(p.threes, 9);
  assert.ok(!('fullHouse' in p));
});
