// 실행: node --test speed-yacht/tests/scoring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreFor, totals, scoreMoves, previewScores, MAX_SCORE, CATEGORIES } from '../js/scoring.js';

test('윗줄 칸: 해당 눈만 더하기', () => {
  assert.equal(scoreFor('ones', [1, 1, 1, 2, 3]), 3);
  assert.equal(scoreFor('sixes', [6, 6, 6, 6, 6]), 30);
  assert.equal(scoreFor('fours', [1, 2, 3, 5, 6]), 0);
});

test('3개 + 2개: 5개 모두 더하기, 정확히 3+2만 인정', () => {
  assert.equal(scoreFor('fullHouse', [5, 5, 5, 2, 2]), 19);
  assert.equal(scoreFor('fullHouse', [6, 6, 6, 5, 5]), 28);
  assert.equal(scoreFor('fullHouse', [4, 4, 4, 4, 4]), 0); // 5개 같은 눈은 3+2 아님
  assert.equal(scoreFor('fullHouse', [2, 2, 2, 2, 5]), 0);
  assert.equal(scoreFor('fullHouse', [1, 1, 2, 2, 3]), 0);
});

test('같은 눈 4개: 그 4개만 더하기', () => {
  assert.equal(scoreFor('fourKind', [6, 6, 6, 6, 2]), 24); // 2는 안 더함
  assert.equal(scoreFor('fourKind', [2, 2, 2, 2, 5]), 8);
  assert.equal(scoreFor('fourKind', [3, 3, 3, 3, 3]), 12); // 5개여도 4개만
  assert.equal(scoreFor('fourKind', [3, 3, 3, 5, 5]), 0);
});

test('1-2-3-4-5: 정확히 1~5만 30점', () => {
  assert.equal(scoreFor('littleStraight', [5, 4, 3, 2, 1]), 30);
  assert.equal(scoreFor('littleStraight', [2, 3, 4, 5, 6]), 0);
  assert.equal(scoreFor('littleStraight', [1, 2, 3, 4, 4]), 0); // 4개 연속은 인정 안 함
});

test('2-3-4-5-6: 정확히 2~6만 30점', () => {
  assert.equal(scoreFor('bigStraight', [6, 5, 4, 3, 2]), 30);
  assert.equal(scoreFor('bigStraight', [1, 2, 3, 4, 5]), 0);
  assert.equal(scoreFor('bigStraight', [2, 3, 4, 5, 5]), 0);
});

test('자유: 5개 합', () => {
  assert.equal(scoreFor('choice', [1, 1, 1, 1, 1]), 5);
  assert.equal(scoreFor('choice', [6, 6, 6, 6, 6]), 30);
});

test('야추: 같은 눈 5개만 50점', () => {
  assert.equal(scoreFor('yacht', [1, 1, 1, 1, 1]), 50);
  assert.equal(scoreFor('yacht', [1, 1, 1, 1, 2]), 0);
});

test('합계: 보너스 없이 칸 점수만 더한다', () => {
  const card = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }; // 63
  assert.deepEqual(totals(card), { total: 63, filled: 6 });
});

test('이론 최대 점수 = 297', () => {
  const best = {
    ones: [1, 1, 1, 1, 1], twos: [2, 2, 2, 2, 2], threes: [3, 3, 3, 3, 3],
    fours: [4, 4, 4, 4, 4], fives: [5, 5, 5, 5, 5], sixes: [6, 6, 6, 6, 6],
    fullHouse: [6, 6, 6, 5, 5], fourKind: [6, 6, 6, 6, 6],
    littleStraight: [1, 2, 3, 4, 5], bigStraight: [2, 3, 4, 5, 6],
    choice: [6, 6, 6, 6, 6], yacht: [6, 6, 6, 6, 6],
  };
  const r = scoreMoves(Object.entries(best).map(([c, d]) => ({ c, d })));
  assert.equal(r.total, MAX_SCORE);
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
