// 만점왕 수학 6-1 퀴즈. 만들 때마다 숫자가 바뀌고 정답은 계산으로 구한다. 줄의 모양은 math-2-1.js 와 같다.
// 분수는 {분자/분모} 로 적으면 화면이 위아래로 쌓아 그린다. 소수는 정수로 계산한 뒤 소수점만 찍는다(소수 계산 오차를 막는다).
import { ends, frac, gcd, jo, nums, ro, wrongs } from './math-kit.js';

// dec(1230, 2) → "12.3"
const dec = (v, places) => {
  const s = String(v).padStart(places + 1, '0');
  const [a, b] = [s.slice(0, s.length - places), s.slice(s.length - places).replace(/0+$/, '')];
  return b ? `${a}.${b}` : a;
};
// 정답 분수와 값이 다르고 서로도 다른 오답 셋을 고른다.
const fracs = ([n, d], candidates) => {
  const g = gcd(n, d); const out = [[n / g, d / g]];
  const add = ([a, b]) => { if (a > 0 && b > 1 && !out.some(([x, y]) => x * b === a * y)) { const k = gcd(a, b); if (b / k > 1) out.push([a / k, b / k]); } };
  candidates.forEach(add);
  for (let k = 1; out.length < 4; k += 1) add([n / g, d / g + k]);
  return out.slice(0, 4).map(([a, b]) => frac(a, b));
};
// lo~hi 가운데 d 와 약분되지 않는 수. 될 때까지 다시 뽑지 않고 후보를 모아 고른다(후보가 없으면 끝없이 돌기 때문).
const coprime = (r, lo, hi, d) => {
  const list = [];
  for (let n = lo; n <= hi; n += 1) if (gcd(n, d) === 1) list.push(n);
  return r.pick(list);
};
const decs = (answer, places, candidates, tail = '') => [answer, ...wrongs(answer, candidates)].map((v) => dec(v, places) + tail);

const FRACTION = [
  (r) => { const n = r.int(3, 9); return { q: `1 ÷ ${n}의 몫을 분수로 나타내면?`, c: fracs([1, n], [[2, n], [1, n + 1], [1, n - 1]]), w: `1을 똑같이 ${n}${ro(n)} 나눈 것 가운데 하나이므로 ${frac(1, n)}입니다.` }; },
  (r) => { const b = r.int(4, 9); const a = coprime(r, 2, b - 1, b); return { q: `${a} ÷ ${b}의 몫을 분수로 나타내면?`, c: [frac(a, b), frac(b, a), frac(1, b), frac(1, a * b)], w: `▲ ÷ ●의 몫은 ●분의 ▲입니다. 그러므로 ${frac(a, b)}입니다.` }; },
  (r) => { const b = r.int(3, 7); const a = coprime(r, b + 1, 2 * b + 5, b); return { q: `${a} ÷ ${b}의 몫을 분수로 나타내면?`, c: [frac(a, b), frac(b, a), frac(1, a), frac(a, a + b)], w: `나누어지는 수 ${a}${jo(a, '이', '가')} 분자, 나누는 수 ${b}${jo(b, '이', '가')} 분모가 됩니다.` }; },
  (r) => { const n = r.int(2, 4); const k = r.int(2, 3); const d = coprime(r, n * k + 1, n * k + 6, n * k); return { q: `${frac(n * k, d)} ÷ ${n} = ?`, c: fracs([k, d], [[n * k * n, d], [n * k, d * n + 1], [k + 1, d], [k, d + n]]), w: `분자 ${n * k}${jo(n * k, '을', '를')} ${n}${ro(n)} 나누면 ${k}입니다. 그러므로 ${frac(k, d)}입니다.` }; },
  (r) => { const [a, d, n] = mixedParts(r); return { q: `${frac(a, d)} ÷ ${n}${jo(n, '을', '를')} 곱셈으로 바르게 나타낸 것은?`, c: [`${frac(a, d)} × ${frac(1, n)}`, `${frac(a, d)} × ${n}`, `${frac(d, a)} × ${frac(1, n)}`, `${frac(d, a)} × ${n}`], w: `자연수로 나누는 것은 그 수 분의 1을 곱하는 것과 같습니다.` }; },
  (r) => { const [a, d, n] = mixedParts(r); return { q: `${frac(a, d)} ÷ ${n} = ?`, c: fracs([a, d * n], [[a * n, d], [a, d + n], [a + n, d * n], [n, a * d]]), w: `${frac(a, d)} × ${frac(1, n)} = ${frac(a, d * n)}` }; },
  (r) => { const [a, d, n] = mixedParts(r); return { q: `물 ${frac(a, d)} L를 ${n}명이 똑같이 나누어 마셨습니다. 한 사람이 마신 물은 몇 L일까요?`, c: fracs([a, d * n], [[a * n, d], [a, d + n], [n, a * d], [a + 1, d * n]]).map((v) => `${v} L`), w: `${frac(a, d)} ÷ ${n} = ${frac(a, d)} × ${frac(1, n)} = ${frac(a, d * n)}` }; },
  (r) => { const d = r.int(3, 5); const whole = r.int(1, 2); const a = coprime(r, 1, d - 1, d); const top = whole * d + a; const n = coprime(r, 2, 5, top); return { q: `${whole}${frac(a, d)} ÷ ${n} = ?`, c: fracs([top, d * n], [[top * n, d], [whole * d * n + a, d * n], [a, d * n], [top, d + n]]), w: `대분수를 가분수로 고치면 ${frac(top, d)}입니다. ${frac(top, d)} × ${frac(1, n)} = ${frac(top, d * n)}` }; },
  (r) => { const [a, d, n] = mixedParts(r); return { q: `□ × ${n} = ${frac(a, d)}|□에 알맞은 수는?`, c: fracs([a, d * n], [[a * n, d], [a, d + n], [n, a * d], [a + n, d * n]]), w: `□ = ${frac(a, d)} ÷ ${n} = ${frac(a, d * n)}` }; },
  (r) => { const [name, n] = r.pick([['정삼각형', 3], ['정사각형', 4], ['정오각형', 5]]); const d = coprime(r, n === 5 ? 7 : 5, 9, n); const a = coprime(r, 2, d - 1, d * n); return { q: `둘레가 ${frac(a, d)} m인 ${name}이 있습니다. 한 변은 몇 m일까요?`, c: fracs([a, d * n], [[a * n, d], [a, d + n], [a, d * (n + 1)], [n, a * d]]).map((v) => `${v} m`), w: `변의 길이가 모두 같으므로 ${n}${ro(n)} 나눕니다. ${frac(a, d)} ÷ ${n} = ${frac(a, d * n)}` }; },
];
// 분자와 나누는 수가 서로 나누어떨어지지 않는 진분수 a/d 와 자연수 n
function mixedParts(r) {
  const d = r.int(4, 9); const a = coprime(r, 2, d - 1, d); const n = coprime(r, 2, 6, a);
  return [a, d, n];
}

const ANGLE = { 3: '삼각', 4: '사각', 5: '오각', 6: '육각', 7: '칠각', 8: '팔각' };
const near = (n, kind) => [n + 1, n - 1, n + 2, n - 2].filter((k) => ANGLE[k]).map((k) => `${ANGLE[k]}${kind}`);
const SOLID = [
  (r) => { const n = r.int(3, 6); return { q: '이 입체도형의 이름은 무엇일까요?', f: `prism:${n}`, c: [`${ANGLE[n]}기둥`, `${ANGLE[n]}뿔`, ...near(n, '기둥')].slice(0, 4), w: `밑면이 ${ANGLE[n]}형이고 위아래의 두 밑면이 서로 평행하므로 ${ANGLE[n]}기둥입니다.` }; },
  (r) => { const n = r.int(3, 8); return { q: `각기둥의 밑면이 ${ANGLE[n]}형입니다. 이 각기둥의 이름은?`, c: [`${ANGLE[n]}기둥`, `${ANGLE[n]}뿔`, ...near(n, '기둥')].slice(0, 4), w: `각기둥의 이름은 밑면의 모양에 따라 정합니다.` }; },
  (r) => { const [q, right, others, w] = r.pick([['각기둥의 옆면은 어떤 모양일까요?', '직사각형', ['삼각형', '원', '오각형'], '각기둥의 옆면은 모두 직사각형입니다.'], ['각기둥에서 밑면은 몇 개일까요?', '2개', ['1개', '3개', '4개'], '각기둥에는 서로 평행하고 합동인 밑면이 2개 있습니다.'], ['각기둥의 높이는 무엇일까요?', '두 밑면 사이의 거리', ['밑면의 한 변의 길이', '옆면의 개수', '밑면의 둘레'], '각기둥의 높이는 두 밑면 사이의 거리입니다.']]); return { q, c: [right, ...others], w }; },
  (r) => { const n = r.int(3, 8); return { q: `${ANGLE[n]}기둥의 면은 모두 몇 개일까요?`, c: nums(n + 2, [n, n + 1, 2 * n, 3 * n], '개'), w: `옆면이 ${n}개, 밑면이 2개이므로 모두 ${n + 2}개입니다.` }; },
  (r) => { const n = r.int(3, 8); return { q: `${ANGLE[n]}기둥의 꼭짓점은 모두 몇 개일까요?`, c: nums(2 * n, [n, n + 1, n + 2, 3 * n], '개'), w: `두 밑면에 꼭짓점이 ${n}개씩 있으므로 모두 ${2 * n}개입니다.` }; },
  (r) => { const n = r.int(3, 8); return { q: `${ANGLE[n]}기둥의 모서리는 모두 몇 개일까요?`, c: nums(3 * n, [2 * n, n + 2, n, 4 * n], '개'), w: `두 밑면에 ${n}개씩, 옆에 ${n}개이므로 ${n} × 3 = ${3 * n}개입니다.` }; },
  (r) => { const n = r.int(3, 6); return { q: `어떤 각기둥의 전개도에 ${ANGLE[n]}형이 2개, 직사각형이 ${n}개 있습니다. 접으면 무엇이 될까요?`.replace('사각형이 2개, 직사각형이 4개', '밑면으로 쓰는 사각형이 2개, 옆면으로 쓰는 직사각형이 4개'), c: [`${ANGLE[n]}기둥`, `${ANGLE[n]}뿔`, ...near(n, '기둥')].slice(0, 4), w: `밑면이 ${ANGLE[n]}형이고 옆면이 ${n}개이므로 ${ANGLE[n]}기둥입니다.` }; },
  (r) => { const n = r.int(3, 6); return { q: '이 입체도형의 이름은 무엇일까요?', f: `pyramid:${n}`, c: [`${ANGLE[n]}뿔`, `${ANGLE[n]}기둥`, ...near(n, '뿔')].slice(0, 4), w: `밑면이 ${ANGLE[n]}형 하나이고 옆면이 모두 삼각형이므로 ${ANGLE[n]}뿔입니다.` }; },
  (r) => { const [q, right, others, w] = r.pick([['각뿔의 옆면은 어떤 모양일까요?', '삼각형', ['직사각형', '원', '오각형'], '각뿔의 옆면은 모두 삼각형입니다.'], ['각뿔에서 밑면은 몇 개일까요?', '1개', ['2개', '3개', '4개'], '각뿔은 밑면이 1개입니다.'], ['각뿔에서 옆면이 모두 만나는 점의 이름은?', '각뿔의 꼭짓점', ['밑면', '모서리', '높이'], '옆면이 모두 만나는 점을 각뿔의 꼭짓점이라고 합니다.']]); return { q, c: [right, ...others], w }; },
  (r) => { const n = r.int(3, 8); const part = r.pick(['면', '꼭짓점']); return { q: `${ANGLE[n]}뿔의 ${part}은 모두 몇 개일까요?`, c: nums(n + 1, [n, n + 2, 2 * n, 3 * n], '개'), w: part === '면' ? `옆면이 ${n}개, 밑면이 1개이므로 모두 ${n + 1}개입니다.` : `밑면에 ${n}개, 위에 1개이므로 모두 ${n + 1}개입니다.` }; },
  (r) => { const n = r.int(3, 8); return { q: `${ANGLE[n]}뿔의 모서리는 모두 몇 개일까요?`, c: nums(2 * n, [n, n + 1, 3 * n, n + 2], '개'), w: `밑면에 ${n}개, 옆에 ${n}개이므로 ${n} × 2 = ${2 * n}개입니다.` }; },
  (r) => { const n = r.int(4, 7); const [kind, part, count, why] = r.pick([['기둥', '꼭짓점', 2 * n, '각기둥의 꼭짓점의 수는 밑면의 변의 수의 2배입니다.'], ['기둥', '모서리', 3 * n, '각기둥의 모서리의 수는 밑면의 변의 수의 3배입니다.'], ['뿔', '모서리', 2 * n, '각뿔의 모서리의 수는 밑면의 변의 수의 2배입니다.']]); return { q: `${part}${part === '꼭짓점' ? '이' : '가'} ${count}개인 각${kind}의 이름은?`, c: [`${ANGLE[n]}${kind}`, ...near(n, kind)].slice(0, 4), w: `${why} ${count} ÷ ${count / n} = ${n}이므로 ${ANGLE[n]}${kind}입니다.` }; },
  (r) => { const n = r.int(3, 6); const a = r.int(3, 6); const h = r.int(7, 10); const all = 2 * n * a + n * h; return { q: `한 변이 ${a} cm인 정${ANGLE[n]}형을 밑면으로 하고 높이가 ${h} cm인 각기둥이 있습니다. 모든 모서리의 길이의 합은?`, c: nums(all, [n * a + n * h, 2 * n * a + h, n * (a + h) + a, all + n], ' cm'), w: `${a} cm가 ${2 * n}개, ${h} cm가 ${n}개입니다. ${2 * n * a} + ${n * h} = ${all}` }; },
];

const DECIMAL = [
  (r) => { const n = r.pick([2, 3]); const q = Number([1, 2, 3].map(() => r.int(1, n === 2 ? 4 : 3)).join('')); const place = r.pick([1, 2]); return { q: `${q * n} ÷ ${n} = ${q}입니다. ${dec(q * n, place)} ÷ ${n}의 몫은?`, c: [dec(q, place), dec(q, 3 - place), String(q), dec(q, 3)], w: `나누어지는 수가 ${place === 1 ? '{1/10}' : '{1/100}'}배가 되면 몫도 ${place === 1 ? '{1/10}' : '{1/100}'}배가 됩니다.` }; },
  (r) => { const n = r.int(3, 9); const q = r.int(12, 98); const d = q % 10 === 0 ? q + 3 : q; return { q: `${dec(d * n, 1)} ÷ ${n} = ?`, c: decs(d, 1, [d * 10, d + 10, d - 10, d + 1]), w: `${d * n} ÷ ${n} = ${d}이고, ${dec(d * n, 1)}${jo(dec(d * n, 1), '은', '는')} ${d * n}의 {1/10}배이므로 몫도 ${d}의 {1/10}배인 ${dec(d, 1)}입니다.` }; },
  (r) => { const n = r.int(3, 9); const q = r.int(112, 498); const d = q % 10 === 0 ? q + 3 : q; return { q: `${dec(d * n, 2)} ÷ ${n} = ?`, c: decs(d, 2, [d * 10, d + 10, d - 10, d + 1]), w: `${d * n} ÷ ${n} = ${d}이고, ${dec(d * n, 2)}${jo(dec(d * n, 2), '은', '는')} ${d * n}의 {1/100}배이므로 몫도 ${d}의 {1/100}배인 ${dec(d, 2)}입니다.` }; },
  (r) => { const n = r.int(3, 9); const q = r.int(12, 98); const d = q % 10 === 0 ? q + 3 : q; return { q: `${dec(d * n, 2)} ÷ ${n} = ?`, c: decs(d, 2, [d * 10, d * 100, d + 10, d + 1]), w: `나누어지는 수가 나누는 수보다 작으면 몫은 1보다 작습니다. 몫은 ${dec(d, 2)}입니다.` }; },
  (r) => { const n = r.int(3, 9); const list = r.shuffle([12, 14, 16, 18, 23, 27]).slice(0, 3); const small = r.int(4, 9); return { q: '몫이 1보다 작은 나눗셈은?', c: [`${dec(small * n, 1)} ÷ ${n}`, ...list.map((q) => `${dec(q * n, 1)} ÷ ${n}`)], w: `나누어지는 수가 나누는 수 ${n}보다 작아야 몫이 1보다 작습니다.` }; },
  (r) => { const q = r.int(56, 180) * 2; const d = q % 10 === 0 ? q + 2 : q; const n = 5; return { q: `${dec(d * n, 2)} ÷ ${n} = ?`, c: decs(d, 2, [d * 10, d + 10, d - 10, d + 2]), w: `나누어떨어지지 않으면 소수 오른쪽 끝에 0이 있는 것으로 보고 계속 나눕니다. 몫은 ${dec(d, 2)}입니다.` }; },
  (r) => { const n = r.int(3, 9); const a = r.int(1, 6); const b = r.int(Math.ceil(10 / n) > 1 ? 2 : 1, 9); const d = a * 100 + b; return { q: `${dec(d * n, 2)} ÷ ${n} = ?`, c: [dec(d, 2), dec(a * 10 + b, 1), dec(a * 1000 + b, 3), dec(d * 10, 2)], w: `소수 첫째 자리에서 나눌 수 없으면 몫에 0을 쓰고 다음 자리를 내려 계산합니다. 몫은 ${dec(d, 2)}입니다.` }; },
  (r) => { const [n, unit] = r.pick([[2, 50], [4, 25], [5, 20], [8, null]]); if (n === 8) { const a = r.pick([4, 12, 20, 28]); return { q: `${a} ÷ 8의 몫을 소수로 나타내면?`, c: decs(a * 125, 3, [a * 1250, a * 125 + 1000, a * 125 + 250, a * 12500]), w: `${a}${jo(a, '을', '를')} ${a}.0으로 보고 나누면 ${dec(a * 125, 3)}입니다.` }; } const a = coprime(r, 3, 19, n); return { q: `${a} ÷ ${n}의 몫을 소수로 나타내면?`, c: decs(a * unit, 2, [a * unit * 10, a * unit + 100, a * unit + 10, a * unit - 10]), w: `${a}${jo(a, '을', '를')} ${a}.00으로 보고 나누면 ${dec(a * unit, 2)}입니다.` }; },
  (r) => { const [name, n] = r.pick([['정삼각형', 3], ['정사각형', 4], ['정육각형', 6]]); const q = r.int(12, 58); const d = q % 10 === 0 ? q + 1 : q; return { q: `둘레가 ${dec(d * n, 1)} cm인 ${name}의 한 변은 몇 cm일까요?`, c: decs(d, 1, [d * 10, d + 10, d - 10, d + 1], ' cm'), w: `변이 ${n}개이고 길이가 모두 같으므로 ${dec(d * n, 1)} ÷ ${n} = ${dec(d, 1)}입니다.` }; },
  (r) => { const n = r.int(3, 6); const q = r.int(62, 148); const d = q % 10 === 0 ? q + 4 : q; return { q: `무게가 똑같은 책 ${n}권의 무게가 ${dec(d * n, 2)} kg입니다. 책 한 권의 무게는?`, c: decs(d, 2, [d * 10, d + 10, d - 10, d + 1], ' kg'), w: `${dec(d * n, 2)} ÷ ${n} = ${dec(d, 2)}` }; },
  (r) => { const n = r.int(3, 9); const q = r.int(21, 78); const d = q % 10 === 0 ? q + 3 : q; return { q: `□ × ${n} = ${dec(d * n, 1)}|□에 알맞은 수는?`, c: decs(d, 1, [d * 10, d + 10, d - 10, d + 1]), w: `□ = ${dec(d * n, 1)} ÷ ${n} = ${dec(d, 1)}` }; },
];

const colon = (a, b) => `${a} : ${b}`;
const pair = (r) => { const b = r.int(5, 12); const a = coprime(r, 2, b - 1, b); return [a, b]; };
const RATIO = [
  (r) => { const [a, b] = pair(r); return { q: `"${a}${jo(a, '과', '와')} ${b}의 비"를 기호로 나타내면?`, c: [colon(a, b), colon(b, a), colon(a, a + b), colon(b, a + b)], w: `"■와 ▲의 비"는 ■ : ▲로 씁니다.` }; },
  (r) => { const [a, b] = pair(r); return { q: `"${b}에 대한 ${a}의 비"를 기호로 나타내면?`, c: [colon(a, b), colon(b, a), colon(a, a + b), colon(b, a + b)], w: `"~에 대한"이 붙은 ${b}${jo(b, '이', '가')} 기준이므로 뒤에 씁니다. ${colon(a, b)}` }; },
  (r) => { const [a, b] = pair(r); const base = r.pick([true, false]); return { q: `${colon(a, b)}에서 ${base ? '기준량' : '비교하는 양'}은?`, c: nums(base ? b : a, [base ? a : b, a + b, Math.abs(a - b)]), w: `기호 : 의 오른쪽에 있는 ${b}${jo(b, '이', '가')} 기준량, 왼쪽에 있는 ${a}${jo(a, '이', '가')} 비교하는 양입니다.` }; },
  (r) => { const [a, b] = pair(r); return { q: `남학생이 ${a}명, 여학생이 ${b}명입니다. 전체 학생 수에 대한 여학생 수의 비는?`, c: [colon(b, a + b), colon(a, a + b), colon(a, b), colon(a + b, b)], w: `전체는 ${a} + ${b} = ${a + b}명입니다. 전체가 기준이므로 ${colon(b, a + b)}입니다.` }; },
  (r) => { const [a, b] = pair(r); return { q: `비 ${colon(a, b)}의 비율을 분수로 나타내면?`, c: [frac(a, b), frac(b, a), frac(a, a + b), frac(b, a + b)], w: `비율은 (비교하는 양) ÷ (기준량)이므로 ${frac(a, b)}입니다.` }; },
  (r) => { const [b, unit] = r.pick([[4, 25], [5, 20], [20, 5], [25, 4]]); const a = coprime(r, 1, b - 1, b); return { q: `비 ${colon(a, b)}의 비율을 소수로 나타내면?`, c: decs(a * unit, 2, [a * unit * 10, a * unit + 10, a * unit - 10, a * unit + 5]), w: `${a} ÷ ${b} = ${dec(a * unit, 2)}` }; },
  (r) => { const v = r.pick([r.int(2, 9), r.int(12, 98)]); return { q: `비율 ${dec(v, 2)}${jo(dec(v, 2), '을', '를')} 백분율로 나타내면?`, c: [`${v}%`, `${dec(v, 1)}%`, `${v * 10}%`, `${dec(v, 2)}%`], w: `비율에 100을 곱하고 %를 붙입니다. ${dec(v, 2)} × 100 = ${v}` }; },
  (r) => { const [b, unit] = r.pick([[4, 25], [5, 20], [10, 10], [20, 5], [25, 4]]); const a = coprime(r, 1, b - 1, b); return { q: `비율 ${frac(a, b)}${jo(a, '을', '를')} 백분율로 나타내면?`, c: nums(a * unit, [100 - a * unit, a * 10, a * unit + 10, a * unit - 5], '%'), w: `${frac(a, b)} × 100 = ${a * unit}이므로 ${a * unit}%입니다.` }; },
  (r) => { const base = r.pick([20, 25, 50]); const pct = r.pick([20, 40, 60, 80]); const part = (base * pct) / 100; return { q: `화살 ${base}개를 쏘아 ${part}개를 맞혔습니다. 맞힌 비율은 몇 %일까요?`, c: nums(pct, [100 - pct, part, pct + 10, pct - 10], '%'), w: `${frac(part, base)} × 100 = ${pct}` }; },
  (r) => { const v = r.int(4, 9) * 10; const t = r.int(2, 5); return { q: `자동차가 ${v * t} km를 가는 데 ${t}시간이 걸렸습니다. 걸린 시간에 대한 간 거리의 비율은?`, c: nums(v, [v * t, v + 10, v - 10, v + t]), w: `(간 거리) ÷ (걸린 시간)이므로 ${v * t} ÷ ${t} = ${v}입니다.` }; },
  (r) => { const water = r.pick([200, 300, 400, 500]); const pct = r.pick([5, 10, 15, 20]); const salt = (water * pct) / 100; return { q: `소금 ${salt} g이 녹아 있는 소금물 ${water} g이 있습니다. 소금물 양에 대한 소금 양의 비율은 몇 %일까요?`, c: nums(pct, [salt, pct + 5, pct * 2, 100 - pct], '%'), w: `${frac(salt, water)} × 100 = ${pct}` }; },
  (r) => { const price = r.pick([5000, 8000, 10000, 20000]); const pct = r.pick([10, 20, 25, 30, 40]); const cut = (price * pct) / 100; return { q: `${price}원짜리 물건을 ${price - cut}원에 샀습니다. 할인율은 몇 %일까요?`, c: nums(pct, [100 - pct, pct + 10, pct - 5, pct + 5], '%'), w: `할인받은 금액은 ${cut}원입니다. ${frac(cut, price)} × 100 = ${pct}` }; },
];

// 합이 100인 서로 다른 백분율 네 개를 큰 차례로 만들고 이름을 붙인다.
const SHARES = [[40, 30, 20, 10], [45, 25, 20, 10], [35, 30, 20, 15], [50, 25, 15, 10], [40, 25, 20, 15]];
const TOPICS = [['좋아하는 운동', ['축구', '수영', '줄넘기', '배드민턴']], ['좋아하는 과일', ['딸기', '포도', '수박', '사과']], ['좋아하는 과목', ['체육', '미술', '수학', '과학']], ['가고 싶은 곳', ['바다', '산', '놀이공원', '박물관']]];
const share = (r, kind) => {
  const [title, names] = r.pick(TOPICS); const pct = r.pick(SHARES); const who = r.shuffle(names);
  const items = pct.map((p, i) => [who[i], p]);
  return { title, items, f: `${kind}:${items.map(([n, p]) => `${n}=${p}`).join(',')}` };
};
const others = (items, i) => items.filter((_, k) => k !== i).map(([n]) => n);
const GRAPH = [
  (r) => { const s = share(r, 'band'); return { q: `${s.title}을 조사한 띠그래프입니다. 가장 많은 학생이 고른 것은?`, f: s.f, c: [s.items[0][0], ...others(s.items, 0)], w: `띠에서 차지하는 부분이 가장 긴 것은 ${s.items[0][1]}%인 ${s.items[0][0]}입니다.` }; },
  (r) => { const s = share(r, 'band'); const i = r.int(0, 2); const [[a, p], [b, q]] = [s.items[i], s.items[i + 1]]; return { q: `${s.title}을 조사한 띠그래프입니다. ${a}${ends(a) ? '과' : '와'} ${b}${ends(b) ? '을' : '를'} 고른 학생의 비율을 더하면 몇 %일까요?`, f: s.f, c: nums(p + q, [p, q, p + q + 5, p + q - 5], '%'), w: `${p} + ${q} = ${p + q}이므로 ${p + q}%입니다.` }; },
  (r) => { const s = share(r, 'band'); const i = r.int(0, 3); const miss = s.items[i][1]; return { q: `${s.title}을 조사한 띠그래프입니다. □ 안에 알맞은 수는?`, f: s.f.replace(`${s.items[i][0]}=${miss}`, `${s.items[i][0]}=?${miss}`), c: nums(miss, [miss + 5, miss - 5, miss + 10, 100 - miss], ''), w: `백분율의 합은 100%입니다. 100 - ${s.items.filter((_, k) => k !== i).map(([, p]) => p).join(' - ')} = ${miss}` }; },
  (r) => { const total = r.pick([20, 25, 40, 50]); const pct = r.pick([20, 40, 60, 80]); const part = (total * pct) / 100; return { q: `학생 ${total}명 가운데 ${part}명이 책 읽기를 골랐습니다. 띠그래프에 몇 %로 나타내야 할까요?`, c: nums(pct, [part, 100 - pct, pct + 10, pct - 10], '%'), w: `${frac(part, total)} × 100 = ${pct}` }; },
  (r) => { const s = share(r, 'pie'); const i = r.int(1, 3); return { q: `${s.title}을 조사한 원그래프입니다. ${s.items[i][0]}${ends(s.items[i][0]) ? '을' : '를'} 고른 학생은 전체의 몇 %일까요?`, f: s.f, c: nums(s.items[i][1], s.items.filter((_, k) => k !== i).map(([, p]) => p), '%'), w: `원그래프에서 ${s.items[i][0]} 부분에 적힌 수를 읽으면 ${s.items[i][1]}%입니다.` }; },
  (r) => { const s = share(r, 'pie'); const total = r.pick([200, 300, 400]); const i = r.int(0, 3); const v = (total * s.items[i][1]) / 100; return { q: `학생 ${total}명이 ${s.title}을 조사한 원그래프입니다. ${s.items[i][0]}${ends(s.items[i][0]) ? '을' : '를'} 고른 학생은 몇 명일까요?`, f: s.f, c: nums(v, [s.items[i][1], v + 20, v - 20, total - v], '명', { step: 10 }), w: `${total}명의 ${s.items[i][1]}%이므로 ${total} × ${frac(s.items[i][1], 100)} = ${v}명입니다.` }; },
  (r) => { const [q, right, w] = r.pick([['각 항목이 전체에서 차지하는 비율을 나타내기에 가장 알맞은 그래프는?', '원그래프', '띠그래프와 원그래프는 전체에 대한 각 부분의 비율을 한눈에 보여 줍니다.'], ['하루 동안 기온이 변하는 모습을 나타내기에 가장 알맞은 그래프는?', '꺾은선그래프', '시간에 따라 변하는 모습은 꺾은선그래프로 나타내면 알아보기 쉽습니다.']]); return { q, c: [right, ...['꺾은선그래프', '원그래프'].filter((g) => g !== right), '그림그래프', '막대그래프'], w }; },
  (r) => { const [a, b, k] = r.pick([[40, 20, 2], [45, 15, 3], [30, 10, 3], [40, 10, 4], [50, 25, 2], [30, 15, 2]]); return { q: `띠그래프에서 개를 키우는 집은 ${a}%, 고양이를 키우는 집은 ${b}%입니다. 개를 키우는 집은 고양이를 키우는 집의 몇 배일까요?`, c: nums(k, [k + 1, k + 2, a - b, 1], '배'), w: `${a} ÷ ${b} = ${k}` }; },
  (r) => { const len = r.pick([20, 30, 40]); const pct = r.pick([20, 30, 40, 60]); const v = (len * pct) / 100; return { q: `전체 길이가 ${len} cm인 띠그래프가 있습니다. ${pct}%인 항목의 길이는 몇 cm일까요?`, c: nums(v, [pct, v + 2, v - 2, len - v], ' cm'), w: `${len} × ${frac(pct, 100)} = ${v}` }; },
  (r) => { const [k, pct] = r.pick([[4, 25], [5, 20], [2, 50], [10, 10]]); const v = r.int(3, 9) * (k === 10 ? 2 : 4); return { q: `원그래프에서 겨울을 좋아하는 학생은 ${pct}%이고 ${v}명입니다. 조사한 학생은 모두 몇 명일까요?`, c: nums(v * k, [v * k + v, v * k - v, v + pct, v * (k + 2)], '명'), w: `${pct}%의 ${k}배가 100%이므로 ${v} × ${k} = ${v * k}입니다.` }; },
];

const VOLUME = [
  (r) => { const [a, b, c] = [r.int(2, 5), r.int(2, 4), r.int(2, 4)]; return { q: `부피가 1 cm³인 쌓기나무를 가로 ${a}개, 세로 ${b}개, 높이 ${c}층으로 쌓았습니다. 부피는 몇 cm³일까요?`, c: nums(a * b * c, [a * b, a + b + c, a * b * c + a, a * b * c - b], ' cm³'), w: `${a} × ${b} × ${c} = ${a * b * c}개이므로 ${a * b * c} cm³입니다.` }; },
  (r) => { const [a, b, c] = [r.int(4, 9), r.int(3, 6), r.int(2, 7)]; return { q: '이 직육면체의 부피는 몇 cm³일까요?', f: `box:${a}:${b}:${c}`, c: nums(a * b * c, [2 * (a * b + b * c + c * a), a * b + c, a + b + c, a * b * c + a * b], ' cm³'), w: `(가로) × (세로) × (높이) = ${a} × ${b} × ${c} = ${a * b * c}` }; },
  (r) => { const a = r.int(3, 9); return { q: `한 모서리가 ${a} cm인 정육면체의 부피는 몇 cm³일까요?`, c: nums(a ** 3, [6 * a * a, a * a, 3 * a, 12 * a], ' cm³'), w: `${a} × ${a} × ${a} = ${a ** 3}` }; },
  (r) => { const n = r.int(2, 9); return r.pick([true, false]) ? { q: `${n} m³는 몇 cm³일까요?`, c: [6, 2, 4, 3].map((z) => `${n}${'0'.repeat(z)} cm³`), w: `1 m³는 1000000 cm³입니다. 그러므로 ${n} m³는 ${n}000000 cm³입니다.` } : { q: `${n}000000 cm³는 몇 m³일까요?`, c: [`${n} m³`, `${n}0 m³`, `${n}00 m³`, `${n}000 m³`], w: `1000000 cm³는 1 m³입니다. 그러므로 ${n}000000 cm³는 ${n} m³입니다.` }; },
  (r) => { const [a, b, c] = [r.int(2, 5), r.int(2, 4), r.int(3, 6)]; const v = a * b * c; return { q: `부피가 ${v} cm³이고 가로가 ${a} cm, 세로가 ${b} cm인 직육면체의 높이는 몇 cm일까요?`, c: nums(c, [c + 1, c - 1, a * b, c + 2], ' cm'), w: `${a} × ${b} × □ = ${v}이므로 □ = ${v} ÷ ${a * b} = ${c}입니다.` }; },
  (r) => { const [a, b, c] = [r.int(4, 8), r.int(3, 6), r.int(2, 5)]; const s = 2 * (a * b + b * c + c * a); return { q: '이 직육면체의 겉넓이는 몇 cm²일까요?', f: `box:${a}:${b}:${c}`, c: nums(s, [s / 2, a * b * c, s + 2 * a, s - 2 * b], ' cm²'), w: `세 면의 넓이의 합에 2를 곱합니다. (${a * b} + ${b * c} + ${c * a}) × 2 = ${s}` }; },
  (r) => { const a = r.int(3, 9); return { q: `한 모서리가 ${a} cm인 정육면체의 겉넓이는 몇 cm²일까요?`, c: nums(6 * a * a, [a ** 3, 4 * a * a, a * a, 12 * a], ' cm²'), w: `한 면의 넓이가 ${a * a} cm²이고 면이 6개이므로 ${a * a} × 6 = ${6 * a * a}입니다.` }; },
  (r) => { const a = r.int(3, 9); return { q: `겉넓이가 ${6 * a * a} cm²인 정육면체의 한 모서리는 몇 cm일까요?`, c: nums(a, [a * a, a + 1, a - 1, a + 2], ' cm'), w: `한 면의 넓이는 ${6 * a * a} ÷ 6 = ${a * a} cm²입니다. ${a} × ${a} = ${a * a}이므로 ${a} cm입니다.` }; },
  (r) => { const [a, b, c] = [r.int(2, 5), r.int(2, 5), r.int(2, 4)]; return { q: `가로 ${a}00 cm, 세로 ${b} m, 높이 ${c} m인 창고의 부피는 몇 m³일까요?`, c: nums(a * b * c, [a * b * c * 100, a * b * c + b, a * b * c * 10, a + b + c], ' m³'), w: `${a}00 cm는 ${a} m입니다. ${a} × ${b} × ${c} = ${a * b * c}` }; },
  (r) => { const k = r.pick([2, 3]); return { q: `정육면체의 모든 모서리를 ${k}배로 늘이면 부피는 몇 배가 될까요?`, c: nums(k ** 3, [k, k * k, 3 * k, 6 * k], '배'), w: `가로, 세로, 높이가 모두 ${k}배가 되므로 ${k} × ${k} × ${k} = ${k ** 3}배입니다.` }; },
];

export default [
  { from: 1, to: 8, name: '분수의 나눗셈', make: FRACTION },
  { from: 9, to: 18, name: '각기둥과 각뿔', make: SOLID },
  { from: 19, to: 28, name: '소수의 나눗셈', make: DECIMAL },
  { from: 29, to: 37, name: '비와 비율', make: RATIO },
  { from: 38, to: 45, name: '여러 가지 그래프', make: GRAPH },
  { from: 46, to: 54, name: '직육면체의 부피와 겉넓이', make: VOLUME },
];
