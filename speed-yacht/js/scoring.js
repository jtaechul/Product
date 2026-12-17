// 점수 계산 — 순수 함수 모음. 브라우저(게임)와 Cloudflare Worker(서버 재계산)가 같은 파일을 쓴다.
// 규칙: 요즘 널리 하는 야추(닌텐도 '세계 놀이 대전 51'의 야추 다이스와 같은 점수표).
// 12칸 + 윗줄 보너스(1~6 칸 합이 63 이상이면 +35).

export const RULES_VERSION = 3;

export const CATEGORIES = [
  { key: 'ones', label: '1', face: 1, hint: '1만 더하기', example: [1, 1, 1, 4, 6], exampleScore: 3 },
  { key: 'twos', label: '2', face: 2, hint: '2만 더하기', example: [2, 2, 3, 5, 6], exampleScore: 4 },
  { key: 'threes', label: '3', face: 3, hint: '3만 더하기', example: [3, 3, 3, 3, 1], exampleScore: 12 },
  { key: 'fours', label: '4', face: 4, hint: '4만 더하기', example: [4, 4, 1, 2, 6], exampleScore: 8 },
  { key: 'fives', label: '5', face: 5, hint: '5만 더하기', example: [5, 5, 5, 2, 3], exampleScore: 15 },
  { key: 'sixes', label: '6', face: 6, hint: '6만 더하기', example: [6, 6, 1, 3, 4], exampleScore: 12 },
  { key: 'choice', label: '자유', hint: '5개 모두 더하기', need: '아무 눈이나', example: [6, 5, 5, 3, 2], exampleScore: 21 },
  { key: 'fourKind', label: '같은 눈 4개', hint: '5개 모두 더하기', need: '같은 눈 4개 이상', example: [6, 6, 6, 6, 2], exampleScore: 26 },
  { key: 'fullHouse', label: '3개 + 2개', hint: '5개 모두 더하기', need: '같은 눈 3개와 같은 눈 2개', example: [5, 5, 5, 2, 2], exampleScore: 19 },
  { key: 'smallStraight', label: '4개 연속', hint: '15점', need: '이어지는 눈 4개 (예: 2-3-4-5)', example: [2, 3, 4, 5, 5], exampleScore: 15 },
  { key: 'largeStraight', label: '5개 연속', hint: '30점', need: '이어지는 눈 5개 (1-2-3-4-5 또는 2-3-4-5-6)', example: [2, 3, 4, 5, 6], exampleScore: 30 },
  { key: 'yacht', label: '야추', hint: '50점', need: '같은 눈 5개', example: [4, 4, 4, 4, 4], exampleScore: 50 },
];

// 윗줄 보너스: 1~6 칸 합이 63(각 눈을 3개씩 모은 점수) 이상이면 35점을 더 준다
export const BONUS_AT = 63;
export const BONUS = 35;

// 이론 최대: 윗줄 105 + 보너스 35 + 자유 30 + 같은 눈 4개 30 + 3개+2개 30 + 연속 15+30 + 야추 50
export const MAX_SCORE = 325;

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
    case 'fullHouse': return (n.includes(3) && n.includes(2)) || n.includes(5) ? sum(dice) : 0; // 같은 눈 5개도 인정
    case 'smallStraight': return [1, 2, 3].some(a => [a, a + 1, a + 2, a + 3].every(f => n[f] >= 1)) ? 15 : 0;
    case 'largeStraight': return [1, 2].some(a => [a, a + 1, a + 2, a + 3, a + 4].every(f => n[f] === 1)) ? 30 : 0;
    case 'yacht': return n.includes(5) ? 50 : 0;
  }
  return 0;
}

/** 이번 눈 기준으로 남은 칸의 예상 점수 { key: 점수 } */
export function previewScores(dice, card) {
  const out = {};
  for (const c of CATEGORIES) if (!(c.key in card)) out[c.key] = scoreFor(c.key, dice);
  return out;
}

/** card: { key: 확정 점수 } → { total: 보너스 포함 합계, filled: 채운 칸 수, upper: 1~6 칸 합, bonus: 0 또는 35 } */
export function totals(card) {
  let total = 0, filled = 0, upper = 0;
  for (const c of CATEGORIES) {
    if (!(c.key in card)) continue;
    filled++;
    total += card[c.key];
    if (c.face) upper += card[c.key];
  }
  const bonus = upper >= BONUS_AT ? BONUS : 0;
  return { total: total + bonus, filled, upper, bonus };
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
