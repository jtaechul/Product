// 수학 문제를 만들 때 함께 쓰는 도구.
export const gcd = (a, b) => (b ? gcd(b, a % b) : a);
// 화면에서 위아래로 쌓은 분수로 바꿔 그리는 표시. 예: {3/4}
export const frac = (n, d) => `{${n}/${d}}`;

// 숫자를 우리말로 읽었을 때 받침이 있는지에 따라 조사를 고른다: jo(5, '이', '가') → '가'
const BATCHIM = { 0: true, 1: true, 2: false, 3: true, 4: false, 5: false, 6: true, 7: true, 8: true, 9: false };
export const jo = (n, withBatchim, without) => (BATCHIM[String(n).at(-1)] ? withBatchim : without);

export const ro = (n) => (/[036]$/.test(String(n)) ? '으로' : '로');
// 우리말 낱말의 끝 글자에 받침이 있는지
export const ends = (word) => (word.charCodeAt(word.length - 1) - 44032) % 28 > 0;

// 정답과 헷갈릴 만한 수 가운데 정답과 다르고 서로 겹치지 않는 세 개를 고른다. 모자라면 정답 가까이의 수로 채운다.
export function wrongs(answer, candidates, { min = 1, step = 1 } = {}) {
  const out = [];
  const add = (v) => { if (Number.isInteger(v) && v >= min && v !== answer && !out.includes(v)) out.push(v); };
  candidates.forEach(add);
  for (let k = 1; out.length < 3; k += 1) { add(answer + k * step); if (out.length < 3) add(answer - k * step); }
  return out.slice(0, 3);
}

// 정답과 오답을 "정답 먼저" 줄로 묶는다. tail 은 뒤에 붙는 단위.
export const nums = (answer, candidates, tail = '', options) => [answer, ...wrongs(answer, candidates, options)].map((v) => `${v}${tail}`);
