// 점수 계산 — 순수 함수 모음. 브라우저(게임)와 Cloudflare Worker(서버 재계산)가 같은 파일을 쓴다.

export const CATEGORIES = [
  { key: 'ones', label: '1', face: 1 },
  { key: 'twos', label: '2', face: 2 },
  { key: 'threes', label: '3', face: 3 },
  { key: 'fours', label: '4', face: 4 },
  { key: 'fives', label: '5', face: 5 },
  { key: 'sixes', label: '6', face: 6 },
  { key: 'choice', label: '초이스' },
  { key: 'fourKind', label: '포카드' },
  { key: 'fullHouse', label: '풀하우스' },
  { key: 'smallStraight', label: '스몰 스트레이트' },
  { key: 'largeStraight', label: '라지 스트레이트' },
  { key: 'yacht', label: '야추' },
];

export const UPPER_KEYS = CATEGORIES.filter(c => c.face).map(c => c.key);
export const UPPER_BONUS_AT = 63;
export const UPPER_BONUS = 35;
// 이론 최대: 상단 105 + 보너스 35 + 초이스 30 + 포카드 30 + 풀하우스 25 + 스몰 30 + 라지 40 + 야추 50
export const MAX_SCORE = 345;

const CAT_MAP = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));

export function isValidDice(dice) {
  return Array.isArray(dice) && dice.length === 5 &&
    dice.every(v => Number.isInteger(v) && v >= 1 && v <= 6);
}

function faceCounts(dice) {
  const n = [0, 0, 0, 0, 0, 0, 0];
  for (const v of dice) n[v]++;
  return n;
}

const sum = dice => dice.reduce((a, b) => a + b, 0);

function hasRun(n, from, len) {
  for (let f = from; f < from + len; f++) if (!n[f]) return false;
  return true;
}

/** 주사위 5개를 해당 칸에 넣었을 때의 점수 */
export function scoreFor(key, dice) {
  const cat = CAT_MAP[key];
  if (!cat) throw new Error(`unknown category: ${key}`);
  if (!isValidDice(dice)) throw new Error('invalid dice');
  const n = faceCounts(dice);
  if (cat.face) return n[cat.face] * cat.face;
  switch (key) {
    case 'choice': return sum(dice);
    case 'fourKind': return n.some(c => c >= 4) ? sum(dice) : 0;
    case 'fullHouse': return n.includes(3) && n.includes(2) ? 25 : 0;
    case 'smallStraight': return hasRun(n, 1, 4) || hasRun(n, 2, 4) || hasRun(n, 3, 4) ? 30 : 0;
    case 'largeStraight': return hasRun(n, 1, 5) || hasRun(n, 2, 5) ? 40 : 0;
    case 'yacht': return n.some(c => c === 5) ? 50 : 0;
  }
  return 0;
}

/** 이번 눈 기준으로 남은 칸의 예상 점수 { key: 점수 } */
export function previewScores(dice, card) {
  const out = {};
  for (const c of CATEGORIES) if (!(c.key in card)) out[c.key] = scoreFor(c.key, dice);
  return out;
}

/** card: { key: 확정 점수 } → 합계 */
export function totals(card) {
  let upper = 0, lower = 0, filled = 0;
  for (const c of CATEGORIES) {
    if (!(c.key in card)) continue;
    filled++;
    if (c.face) upper += card[c.key]; else lower += card[c.key];
  }
  const bonus = upper >= UPPER_BONUS_AT ? UPPER_BONUS : 0;
  return { upper, lower, bonus, total: upper + lower + bonus, filled };
}

/**
 * 서버 재계산용: [{ c: 칸 키, d: [주사위 5개] }, ...] → 합계.
 * 칸 중복·잘못된 눈·12개 초과는 예외.
 */
export function scoreMoves(moves) {
  if (!Array.isArray(moves) || moves.length > CATEGORIES.length) throw new Error('invalid moves');
  const card = {};
  for (const m of moves) {
    if (!m || !CAT_MAP[m.c] || m.c in card) throw new Error('invalid move');
    card[m.c] = scoreFor(m.c, m.d);
  }
  return { card, ...totals(card) };
}
