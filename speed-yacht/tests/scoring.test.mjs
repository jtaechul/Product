// 실행: node --test speed-yacht/tests/scoring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreFor, totals, scoreMoves, previewScores, MAX_SCORE, CATEGORIES } from '../js/scoring.js';

test('상단 칸: 해당 눈 수 × 눈 숫자', () => {
  assert.equal(scoreFor('ones', [1, 1, 1, 2, 3]), 3);
  assert.equal(scoreFor('sixes', [6, 6, 6, 6, 6]), 30);
  assert.equal(scoreFor('fours', [1, 2, 3, 5, 6]), 0);
});

test('초이스: 5개 합', () => {
  assert.equal(scoreFor('choice', [1, 1, 1, 1, 1]), 5);
  assert.equal(scoreFor('choice', [6, 6, 6, 6, 6]), 30);
});

test('포카드: 같은 눈 4개 이상이면 5개 합, 3개면 0', () => {
  assert.equal(scoreFor('fourKind', [2, 2, 2, 2, 5]), 13);
  assert.equal(scoreFor('fourKind', [3, 3, 3, 3, 3]), 15); // 5개도 인정
  assert.equal(scoreFor('fourKind', [3, 3, 3, 5, 5]), 0);
});

test('풀하우스: 정확히 3+2만 25', () => {
  assert.equal(scoreFor('fullHouse', [2, 2, 2, 5, 5]), 25);
  assert.equal(scoreFor('fullHouse', [4, 4, 4, 4, 4]), 0); // 5개 같은 눈은 3+2 아님
  assert.equal(scoreFor('fullHouse', [2, 2, 2, 2, 5]), 0);
  assert.equal(scoreFor('fullHouse', [1, 1, 2, 2, 3]), 0);
});

test('스몰 스트레이트: 연속 4개 포함', () => {
  assert.equal(scoreFor('smallStraight', [1, 2, 3, 4, 6]), 30);
  assert.equal(scoreFor('smallStraight', [3, 4, 5, 6, 6]), 30);
  assert.equal(scoreFor('smallStraight', [2, 3, 4, 5, 2]), 30);
  assert.equal(scoreFor('smallStraight', [1, 2, 3, 4, 5]), 30); // 라지도 스몰 충족
  assert.equal(scoreFor('smallStraight', [1, 2, 3, 5, 6]), 0);
});

test('라지 스트레이트: 1~5 또는 2~6', () => {
  assert.equal(scoreFor('largeStraight', [5, 4, 3, 2, 1]), 40);
  assert.equal(scoreFor('largeStraight', [2, 3, 4, 5, 6]), 40);
  assert.equal(scoreFor('largeStraight', [1, 2, 3, 4, 6]), 0);
});

test('야추: 같은 눈 5개', () => {
  assert.equal(scoreFor('yacht', [1, 1, 1, 1, 1]), 50);
  assert.equal(scoreFor('yacht', [1, 1, 1, 1, 2]), 0);
});

test('상단 보너스: 62는 없음, 63부터 +35', () => {
  const at62 = { ones: 2, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }; // 62
  assert.equal(totals(at62).bonus, 0);
  const at63 = { ...at62, ones: 3 }; // 63
  assert.equal(totals(at63).bonus, 35);
  assert.equal(totals(at63).total, 98);
});

test('이론 최대 점수 = 345', () => {
  const best = {
    ones: [1, 1, 1, 1, 1], twos: [2, 2, 2, 2, 2], threes: [3, 3, 3, 3, 3],
    fours: [4, 4, 4, 4, 4], fives: [5, 5, 5, 5, 5], sixes: [6, 6, 6, 6, 6],
    choice: [6, 6, 6, 6, 6], fourKind: [6, 6, 6, 6, 6], fullHouse: [6, 6, 6, 5, 5],
    smallStraight: [1, 2, 3, 4, 6], largeStraight: [2, 3, 4, 5, 6], yacht: [6, 6, 6, 6, 6],
  };
  const r = scoreMoves(Object.entries(best).map(([c, d]) => ({ c, d })));
  assert.equal(r.total, MAX_SCORE);
  assert.equal(r.filled, 12);
});

test('잘못된 입력은 거부', () => {
  assert.throws(() => scoreFor('yacht', [1, 2, 3, 4]));
  assert.throws(() => scoreFor('yacht', [0, 2, 3, 4, 5]));
  assert.throws(() => scoreFor('yacht', [7, 2, 3, 4, 5]));
  assert.throws(() => scoreMoves([{ c: 'ones', d: [1, 1, 1, 1, 1] }, { c: 'ones', d: [1, 1, 1, 1, 1] }]));
  assert.throws(() => scoreMoves([{ c: 'bogus', d: [1, 1, 1, 1, 1] }]));
});

test('미리보기는 이미 쓴 칸을 제외', () => {
  const p = previewScores([3, 3, 3, 5, 5], { fullHouse: 25 });
  assert.equal(Object.keys(p).length, CATEGORIES.length - 1);
  assert.equal(p.threes, 9);
  assert.ok(!('fullHouse' in p));
});
