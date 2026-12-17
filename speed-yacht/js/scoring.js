// 점수 계산 — 순수 함수 모음. 브라우저(게임)와 Cloudflare Worker(서버 재계산)가 같은 파일을 쓴다.
// 규칙: 1938년 원조 요트(Yacht). 12칸, 윗줄 보너스 없음.

export const RULES_VERSION = 2;

export const CATEGORIES = [
  { key: 'ones', label: '1', face: 1, hint: '1만 더하기', example: [1, 1, 1, 4, 6], exampleScore: 3 },
  { key: 'twos', label: '2', face: 2, hint: '2만 더하기', example: [2, 2, 3, 5, 6], exampleScore: 4 },
  { key: 'threes', label: '3', face: 3, hint: '3만 더하기', example: [3, 3, 3, 3, 1], exampleScore: 12 },
  { key: 'fours', label: '4', face: 4, hint: '4만 더하기', example: [4, 4, 1, 2, 6], exampleScore: 8 },
  { key: 'fives', label: '5', face: 5, hint: '5만 더하기', example: [5, 5, 5, 2, 3], exampleScore: 15 },
  { key: 'sixes', label: '6', face: 6, hint: '6만 더하기', example: [6, 6, 1, 3, 4], exampleScore: 12 },
  { key: 'fullHouse', label: '3개 + 2개', hint: '5개 모두 더하기', need: '같은 눈 3개와 같은 눈 2개', example: [5, 5, 5, 2, 2], exampleScore: 19 },
  { key: 'fourKind', label: '같은 눈 4개', hint: '그 4개만 더하기', need: '같은 눈 4개', example: [6, 6, 6, 6, 2], exampleScore: 24 },
  { key: 'littleStraight', label: '1-2-3-4-5', hint: '30점', need: '1부터 5까지 하나씩', example: [1, 2, 3, 4, 5], exampleScore: 30 },
  { key: 'bigStraight', label: '2-3-4-5-6', hint: '30점', need: '2부터 6까지 하나씩', example: [2, 3, 4, 5, 6], exampleScore: 30 },
  { key: 'choice', label: '자유', hint: '5개 모두 더하기', need: '아무 눈이나', example: [6, 5, 5, 3, 2], exampleScore: 21 },
  { key: 'yacht', label: '야추', hint: '50점', need: '같은 눈 5개', example: [4, 4, 4, 4, 4], exampleScore: 50 },
];

// 이론 최대: 윗줄 105 + 3개+2개 28 + 같은 눈 4개 24 + 연속 30+30 + 자유 30 + 야추 50
export const MAX_SCORE = 297;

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
    case 'fullHouse': return n.includes(3) && n.includes(2) ? sum(dice) : 0;
    case 'fourKind': { const f = n.findIndex(c => c >= 4); return f > 0 ? f * 4 : 0; }
    case 'littleStraight': return [1, 2, 3, 4, 5].every(f => n[f] === 1) ? 30 : 0;
    case 'bigStraight': return [2, 3, 4, 5, 6].every(f => n[f] === 1) ? 30 : 0;
    case 'choice': return sum(dice);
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

/** card: { key: 확정 점수 } → 합계 */
export function totals(card) {
  let total = 0, filled = 0;
  for (const c of CATEGORIES) {
    if (!(c.key in card)) continue;
    filled++;
    total += card[c.key];
  }
  return { total, filled };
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
