// 만점왕 수학 2-1 퀴즈. 만들 때마다 숫자가 바뀌고 정답은 계산으로 구한다.
// 함수 하나가 문제 한 가지다: (r) → { q 문제, c [정답, 오답…], w 풀이, f 그림 }. 교과서 차례대로, 쉬운 것부터 놓는다.
import { ends, jo, nums } from './math-kit.js';

const SINO = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const readNumber = (n) => [[100, '백'], [10, '십'], [1, '']].map(([unit, name]) => {
  const d = Math.floor(n / unit) % 10;
  if (d === 0) return '';
  return (d === 1 && unit > 1 ? '' : SINO[d]) + name;
}).join('');
const three = (r) => { const [a, b, c] = r.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]); return [a, b, c]; };

const NUMBERS = [
  (r) => { const k = r.pick([10, 20, 30, 40, 50]); return { q: `100은 ${100 - k}보다 얼마만큼 더 큰 수일까요?`, c: nums(k, [k + 10, k - 10, 100 - k, k + 20], '', { min: 1, step: 10 }), w: `${100 - k}에서 ${k}만큼 더 가면 100이에요.` }; },
  (r) => { const a = r.int(2, 9); return { q: `100이 ${a}개이면 얼마일까요?`, c: nums(a * 100, [a * 10, a, 100 + a]), w: `100이 ${a}개이면 ${a * 100}이에요.` }; },
  (r) => { const [a, b, c] = three(r); return { q: `100이 ${a}개, 10이 ${b}개, 1이 ${c}개인 수는 얼마일까요?`, c: nums(a * 100 + b * 10 + c, [a * 100 + c * 10 + b, c * 100 + b * 10 + a, b * 100 + a * 10 + c]), w: `${a * 100}, ${b * 10}, ${c}${jo(c, '을', '를')} 모으면 ${a * 100 + b * 10 + c}${jo(c, '이에요', '예요')}.` }; },
  (r) => {
    const [a, b, c] = three(r); const n = a * 100 + b * 10 + c; const [d, unit, place] = r.pick([[a, 100, '백'], [b, 10, '십'], [c, 1, '일']]);
    return { q: `${n}에서 숫자 ${d}${jo(d, '이', '가')} 나타내는 값은 얼마일까요?`, c: nums(d * unit, [d, d * 10, d * 100, d * 1000]), w: `${d}${jo(d, '은', '는')} ${place}의 자리 숫자라서 ${d * unit}${jo(d * unit, '을', '를')} 나타내요.` };
  },
  (r) => { const [a, b, c] = three(r); const n = r.pick([a * 100 + b * 10 + c, a * 100 + c, a * 100 + b * 10]); const h = Math.floor(n / 100); const t = Math.floor(n / 10) % 10; const o = n % 10;
    return { q: `"${readNumber(n)}"을 수로 쓰면 얼마일까요?`, c: nums(n, [h * 1000 + t * 10 + o, h * 100 + o * 10 + t, t * 100 + h * 10 + o, h * 10 + (t || o)], '', { min: 100 }), w: `백의 자리는 ${h}, 십의 자리는 ${t}, 일의 자리는 ${o}이므로 ${n}${jo(o, '이에요', '예요')}.` }; },
  (r) => { const [a, b, c] = three(r); return { q: `백의 자리 숫자가 ${a}, 십의 자리 숫자가 ${b}, 일의 자리 숫자가 ${c}인 수는?`, c: nums(a * 100 + b * 10 + c, [c * 100 + b * 10 + a, a * 100 + c * 10 + b, b * 100 + c * 10 + a]), w: `백, 십, 일의 자리 차례대로 쓰면 ${a}${b}${c}${jo(c, '이에요', '예요')}.` }; },
  (r) => { const s = r.int(1, 5) * 100 + r.int(1, 9) * 10 + r.int(0, 9); return { q: `100씩 뛰어 세었어요. 빈칸에 알맞은 수는?|${s} - ${s + 100} - ${s + 200} - (   )`, c: nums(s + 300, [s + 210, s + 201, s + 400]), w: `100씩 뛰어 세면 백의 자리 숫자가 1씩 커져요.` }; },
  (r) => { const s = r.int(1, 8) * 100 + r.int(1, 6) * 10 + r.int(0, 9); return { q: `10씩 뛰어 세었어요. 빈칸에 알맞은 수는?|${s} - ${s + 10} - ${s + 20} - (   )`, c: nums(s + 30, [s + 21, s + 120, s + 40]), w: `10씩 뛰어 세면 십의 자리 숫자가 1씩 커져요.` }; },
  (r) => { const list = pickNumbers(r); const top = Math.max(...list); return { q: '가장 큰 수는 무엇일까요?', c: [top, ...list.filter((v) => v !== top)].map(String), w: `백의 자리부터 차례로 견주어요. 가장 큰 수는 ${top}${jo(top, '이에요', '예요')}.` }; },
  (r) => { const list = pickNumbers(r); const low = Math.min(...list); return { q: '가장 작은 수는 무엇일까요?', c: [low, ...list.filter((v) => v !== low)].map(String), w: `백의 자리부터 차례로 견주어요. 가장 작은 수는 ${low}${jo(low, '이에요', '예요')}.` }; },
  (r) => { const d = r.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 3); const [x, y, z] = [...d].sort((p, q) => q - p); return { q: `수 카드 ${d.join(', ')}${jo(d[2], '을', '를')} 한 번씩 써서 만들 수 있는 가장 큰 세 자리 수는?`, c: nums(x * 100 + y * 10 + z, [x * 100 + z * 10 + y, z * 100 + y * 10 + x, y * 100 + x * 10 + z]), w: `큰 숫자부터 백, 십, 일의 자리에 놓으면 ${x}${y}${z}${jo(z, '이에요', '예요')}.` }; },
  (r) => { const n = r.int(12, 98) * 10 + r.int(2, 7); return { q: `${n - 1}보다 크고 ${n + 1}보다 작은 수는?`, c: nums(n, [n - 1, n + 1, n + 10]), w: `${n - 1}${jo(n - 1, '과', '와')} ${n + 1} 사이에 있는 수는 ${n}${jo(n, '이에요', '예요')}.` }; },
];
// 크기를 견줄 서로 다른 세 자리 수 네 개. 백의 자리가 같은 수를 섞는다.
function pickNumbers(r) {
  const h = r.int(2, 8); const step = r.int(7, 29); const first = h * 100 + r.int(10, 40);
  return r.shuffle([first, first + step, first + step * 2, first + r.pick([-100, 100])]);
}

const SHAPE = { 3: '삼각형', 4: '사각형', 5: '오각형', 6: '육각형' };
const otherShapes = (n) => Object.keys(SHAPE).map(Number).filter((k) => k !== n).map((k) => SHAPE[k]);
const SHAPES = [
  (r) => { const n = r.pick([3, 4]); return { q: '이 도형의 이름은 무엇일까요?', f: `shape:${n}`, c: [SHAPE[n], SHAPE[7 - n], '원', '육각형'], w: `곧은 선 ${n}개로 둘러싸인 도형은 ${SHAPE[n]}이에요.` }; },
  (r) => { const right = r.pick(['뾰족한 부분이 없다', '굴리면 잘 굴러간다', '굽은 선으로 되어 있다']); return { q: '원에 대한 설명으로 알맞은 것은?', f: 'shape:0', c: [right, '변이 4개 있다', '꼭짓점이 3개 있다', '곧은 선으로 되어 있다'], w: '원은 굽은 선으로 된 동그란 도형이고 변과 꼭짓점이 없어요.' }; },
  (r) => { const n = r.pick([3, 4]); const part = r.pick(['변', '꼭짓점']); return { q: `${SHAPE[n]}의 ${part}은 모두 몇 개일까요?`, f: `shape:${n}`, c: nums(n, [n + 1, n - 1, n + 2], '개'), w: `${SHAPE[n]}은 변도 꼭짓점도 ${n}개예요.` }; },
  (r) => { const n = r.pick([3, 4]); return { q: `곧은 선 ${n}개로 둘러싸인 도형은?`, c: [SHAPE[n], SHAPE[7 - n], '원', SHAPE[r.pick([5, 6])]], w: `곧은 선이 ${n}개이면 ${SHAPE[n]}이에요.` }; },
  (r) => { const n = r.pick([5, 6]); return { q: '이 도형의 이름은 무엇일까요?', f: `shape:${n}`, c: [SHAPE[n], ...otherShapes(n)], w: `변이 ${n}개이므로 ${SHAPE[n]}이에요.` }; },
  (r) => { const n = r.pick([5, 6]); const part = r.pick(['변', '꼭짓점']); return { q: `${SHAPE[n]}의 ${part}은 모두 몇 개일까요?`, f: `shape:${n}`, c: nums(n, [n + 1, n - 1, n + 2], '개'), w: `${SHAPE[n]}은 변도 꼭짓점도 ${n}개예요.` }; },
  (r) => { const [ask, n] = r.pick([['칠교판의 조각은 모두', 7], ['칠교판에서 삼각형 조각은', 5], ['칠교판에서 사각형 조각은', 2]]); return { q: `${ask} 몇 개일까요?`, c: nums(n, [7, 5, 2, 4], '개'), w: '칠교판은 삼각형 5개와 사각형 2개, 모두 7조각이에요.' }; },
  () => ({ q: '사각형 색종이를 마주 보는 꼭짓점끼리 이은 선을 따라 한 번 잘랐어요. 무엇이 생길까요?', f: 'shape:4', c: ['삼각형 2개', '사각형 2개', '삼각형 4개', '원 2개'], w: '마주 보는 꼭짓점을 이어 자르면 삼각형이 2개 생겨요.' }),
  (r) => { const a = r.int(3, 5); const b = r.int(1, a - 1); return { q: `쌓기나무를 1층에 ${a}개, 2층에 ${b}개 쌓았어요. 모두 몇 개일까요?`, c: nums(a + b, [a, a - b, a + b + 1, a + b - 1], '개'), w: `${a} + ${b} = ${a + b}이므로 모두 ${a + b}개예요.` }; },
  (r) => { const a = r.int(1, 2); const b = r.int(1, 2); return { q: `삼각형 ${a}개와 사각형 ${b}개의 꼭짓점은 모두 몇 개일까요?`, c: nums(3 * a + 4 * b, [a + b, 4 * a + 3 * b, 3 * a + 4 * b + 1], '개'), w: `삼각형은 꼭짓점이 3개씩, 사각형은 4개씩이라 모두 ${3 * a + 4 * b}개예요.` }; },
];

const carry = (a, b) => (a % 10) + (b % 10) >= 10;
// 조건에 맞는 두 자리 수 두 개. 첫 수를 무작위로 잡고 차례로 살피므로 반드시 끝난다.
const twoDigits = (r, test) => {
  const start = r.int(0, 77); const list = [];
  for (let i = 0; i < 78 && list.length === 0; i += 1) {
    const a = 12 + ((start + i) % 78);
    for (let b = 12; b <= 89; b += 1) if (test(a, b)) list.push([a, b]);
  }
  return r.pick(list);
};
const sum = (a, b) => ({ c: nums(a + b, [a + b - 10, a + b + 10, a + b - 1]), w: `일의 자리끼리 더해 10이 넘으면 십의 자리로 1을 올려요. ${a} + ${b} = ${a + b}` });
const sub = (a, b) => ({ c: nums(a - b, [a - b + 10, a - b - 10, a - b + 1]), w: `일의 자리끼리 뺄 수 없으면 십의 자리에서 10을 받아내려요. ${a} - ${b} = ${a - b}` });
const ADDSUB = [
  (r) => { const a = r.int(2, 8) * 10 + r.int(4, 9); const b = r.int(10 - (a % 10), 9); return { q: `${a} + ${b} = ?`, ...sum(a, b) }; },
  (r) => { const a = r.int(3, 9) * 10 + r.int(0, 5); const b = r.int((a % 10) + 1, 9); return { q: `${a} - ${b} = ?`, ...sub(a, b) }; },
  (r) => { const [a, b] = twoDigits(r, (x, y) => carry(x, y) && x + y < 100); return { q: `${a} + ${b} = ?`, ...sum(a, b) }; },
  (r) => { const a = r.int(4, 9) * 10; const b = r.int(11, a - 11); return { q: `${a} - ${b} = ?`, ...(b % 10 ? sub(a, b) : sub(a, b + 3)), ...(b % 10 ? {} : { q: `${a} - ${b + 3} = ?` }) }; },
  (r) => { const [a, b] = twoDigits(r, (x, y) => x + y > 100 && x + y < 160); return { q: `${a} + ${b} = ?`, ...sum(a, b) }; },
  (r) => { const [a, b] = twoDigits(r, (x, y) => x - y > 10 && x % 10 < y % 10); return { q: `${a} - ${b} = ?`, ...sub(a, b) }; },
  (r) => { const [a, b] = twoDigits(r, (x, y) => x !== y && carry(x, y) && x + y < 90); const t = a + b; return { q: `${a} + ${b} = ${t}${jo(t, '을', '를')} 뺄셈식으로 바르게 나타낸 것은?`, c: [`${t} - ${b} = ${a}`, `${a} - ${b} = ${t}`, `${t} + ${b} = ${a}`, `${b} - ${a} = ${t}`], w: `전체 ${t}에서 한 부분 ${b}${jo(b, '을', '를')} 빼면 다른 부분 ${a}${jo(a, '이', '가')} 남아요.` }; },
  (r) => { const b = r.int(12, 39); const x = r.int(12, 49); return { q: `□에 알맞은 수는?|□ + ${b} = ${x + b}`, c: nums(x, [x + b + b, x + 10, x - 10, x + 1]), w: `${x + b} - ${b} = ${x}` }; },
  (r) => { const x = r.int(12, 39); const y = r.int(12, 49); return { q: `□에 알맞은 수는?|${x + y} - □ = ${y}`, c: nums(x, [x + y + y, x + 10, x - 10, x + 1]), w: `${x + y} - ${y} = ${x}` }; },
  (r) => { const a = r.int(21, 49); const b = r.int(12, 39); const c = r.int(11, 19); return { q: `${a} + ${b} - ${c} = ?`, c: nums(a + b - c, [a + b + c, a + b - c + 10, a + b - c - 10, a + b]), w: `앞에서부터 차례로 계산해요. ${a} + ${b} = ${a + b}, ${a + b} - ${c} = ${a + b - c}` }; },
  (r) => { const a = r.int(51, 89); const b = r.int(12, 39); const c = r.int(11, 29); return { q: `${a} - ${b} + ${c} = ?`, c: nums(a - b + c, [a - b - c, a - b + c + 10, a - b + c - 10, a - b]), w: `앞에서부터 차례로 계산해요. ${a} - ${b} = ${a - b}, ${a - b} + ${c} = ${a - b + c}` }; },
  (r) => { const [thing, unit] = r.pick([['종이학', '개'], ['구슬', '개'], ['딱지', '장'], ['스티커', '장']]); const a = r.int(26, 58); const b = r.int(15, 38); return { q: `${thing}${thing === '종이학' || thing === '구슬' ? '을' : '를'} 어제 ${a}${unit}, 오늘 ${b}${unit} 모았어요. 모두 몇 ${unit}일까요?`, c: nums(a + b, [a + b - 10, a - b, a + b + 10], unit), w: `모두 몇 ${unit}인지 구할 때는 더해요. ${a} + ${b} = ${a + b}` }; },
  (r) => { const a = r.int(42, 85); const b = r.int(15, 38); return { q: `귤이 ${a}개 있었는데 ${b}개를 먹었어요. 남은 귤은 몇 개일까요?`, c: nums(a - b, [a - b + 10, a + b, a - b - 10, a - b + 1], '개'), w: `남은 수를 구할 때는 빼요. ${a} - ${b} = ${a - b}` }; },
  (r) => { const a = r.int(41, 78); const b = r.int(15, 38); return { q: `책을 지우는 ${a}쪽, 동생은 ${b}쪽 읽었어요. 지우는 동생보다 몇 쪽 더 읽었을까요?`, c: nums(a - b, [a + b, a - b + 10, a - b - 10, a - b + 1], '쪽'), w: `차이를 구할 때는 큰 수에서 작은 수를 빼요. ${a} - ${b} = ${a - b}` }; },
];

const LENGTH = [
  (r) => { const list = r.pick([['클립', '연필', '우산', '빗자루'], ['지우개', '필통', '우산', '야구 방망이'], ['콩', '연필', '국자', '빗자루']]); return { q: '책상의 길이를 여러 물건으로 재려고 해요. 재는 횟수가 가장 많은 물건은?', c: list, w: `짧은 물건으로 잴수록 여러 번 재어야 해요. 가장 짧은 것은 ${list[0]}이에요.`.replace('개이에요', '개예요') }; },
  (r) => { const n = r.int(4, 12); return { q: `1 cm가 ${n}번이면 몇 cm일까요?`, c: nums(n, [n + 1, n - 1, n + 10], ' cm'), w: `1 cm가 ${n}번이면 ${n} cm예요.` }; },
  (r) => { const n = r.int(4, 9); return { q: '막대의 길이는 몇 cm일까요?', f: `ruler:0:${n}`, c: nums(n, [n + 1, n - 1, n + 2], ' cm'), w: `눈금 0에서 시작해 ${n}에서 끝나므로 ${n} cm예요.` }; },
  () => ({ q: '자로 길이를 재는 바른 방법은?', c: ['한쪽 끝을 눈금 0에 맞춘다', '가운데를 눈금 0에 맞춘다', '자를 비스듬히 놓는다', '눈금이 없는 쪽으로 잰다'], w: '물건의 한쪽 끝을 눈금 0에 맞추고, 다른 쪽 끝의 눈금을 읽어요.' }),
  (r) => { const a = r.int(1, 4); const n = r.int(3, 6); return { q: '막대의 길이는 몇 cm일까요?', f: `ruler:${a}:${a + n}`, c: nums(n, [a + n, n + 1, n - 1], ' cm'), w: `눈금 ${a}부터 ${a + n}까지 1 cm가 ${n}번 들어가므로 ${n} cm예요.` }; },
  (r) => { const n = r.int(5, 14); return { q: `연필의 한쪽 끝을 0에 맞추었더니 다른 쪽 끝이 ${n} cm 눈금에 가까웠어요. 연필의 길이는?`, c: [`약 ${n} cm`, `약 ${n + 2} cm`, `약 ${n - 2} cm`, `약 ${n + 10} cm`], w: `눈금에 꼭 맞지 않을 때는 가까운 눈금을 읽고 "약"을 붙여요.` }; },
  (r) => { const [thing, right, others] = r.pick([['지우개', '약 4 cm', ['약 40 cm', '약 80 cm', '약 100 cm']], ['새 연필', '약 18 cm', ['약 2 cm', '약 80 cm', '약 100 cm']], ['엄지손톱', '약 1 cm', ['약 10 cm', '약 30 cm', '약 50 cm']]]); return { q: `${thing}의 길이로 가장 알맞은 것은?`, c: [right, ...others], w: `1 cm가 엄지손톱 너비쯤이라고 생각하고 어림해요. ${thing}은 ${right}예요.`.replace('지우개은', '지우개는') }; },
  (r) => { const a = r.int(5, 18); const b = r.int(4, 15); return { q: `길이가 ${a} cm인 끈과 ${b} cm인 끈을 겹치지 않게 이었어요. 모두 몇 cm일까요?`, c: nums(a + b, [Math.abs(a - b), a + b + 1, a + b - 1, a + b + 10], ' cm'), w: `${a} + ${b} = ${a + b}이므로 ${a + b} cm예요.` }; },
  (r) => { const a = r.int(15, 30); const b = r.int(4, 12); return { q: `길이가 ${a} cm인 리본에서 ${b} cm를 잘라 썼어요. 남은 길이는?`, c: nums(a - b, [a + b, a - b + 1, a - b - 1, a - b + 10], ' cm'), w: `${a} - ${b} = ${a - b}이므로 ${a - b} cm가 남아요.` }; },
  (r) => { const k = r.int(2, 4); const n = r.int(3, 5); return { q: `클립 하나의 길이는 ${k} cm예요. 색연필은 클립으로 ${n}번 잰 길이와 같아요. 색연필의 길이는?`, c: nums(k * n, [k + n, k * n + k, k * n - k, k * n + 1], ' cm'), w: `${k} cm를 ${n}번 더하면 ${k * n} cm예요.` }; },
];

const SORT = [
  (r) => { const [a, b] = r.pick([['색깔', '예쁜 것'], ['바퀴의 수', '멋있는 것'], ['다리의 수', '귀여운 것'], ['모양', '마음에 드는 것']]); return { q: '분류하는 기준으로 알맞은 것은?', c: [a, b, '좋아하는 것', '재미있어 보이는 것'], w: `누가 분류해도 결과가 같아야 해요. "${a}"${a.endsWith('수') ? '는' : '은'} 누가 보아도 같아요.` }; },
  (r) => { const [n, right, others] = r.pick([[4, '강아지', ['닭', '뱀', '참새']], [2, '참새', ['고양이', '뱀', '토끼']], [6, '개미', ['오리', '소', '뱀']]]); return { q: `동물을 다리의 수로 분류했어요. 다리가 ${n}개인 동물은?`, c: [right, ...others], w: `${right}는 다리가 ${n}개예요.` }; },
  (r) => { const [n, right, others] = r.pick([[2, '자전거', ['썰매', '자동차', '배']], [4, '자동차', ['자전거', '배', '썰매']], [3, '세발자전거', ['두발자전거', '자동차', '배']]]); return { q: `탈것을 바퀴의 수로 분류했어요. 바퀴가 ${n}개인 것은?`, c: [right, ...others], w: `${right}는 바퀴가 ${n}개예요.` }; },
  (r) => { const [kind, right, rest] = r.pick([['하늘을 나는 동물', '토끼', ['참새', '비둘기', '독수리']], ['과일', '당근', ['사과', '포도', '배']], ['악기', '연필', ['피아노', '북', '바이올린']], ['공', '접시', ['축구공', '야구공', '농구공']]]); return { q: `"${kind}"끼리 모았어요. 잘못 들어간 것은?`, c: [right, ...rest], w: `${right}${ends(right) ? '은' : '는'} "${kind}"${ends(kind) ? '이' : '가'} 아니에요.` }; },
  (r) => { const a = r.int(3, 5); const b = r.int(2, 4); const fruit = r.shuffle(['사과', '포도', '배', '귤', '딸기', '수박']).slice(0, a); const balls = r.shuffle(['축구공', '농구공', '야구공', '탁구공', '배구공']).slice(0, b); return { q: `${r.shuffle([...fruit, ...balls]).join(', ')}|과일은 모두 몇 개일까요?`, c: nums(a, [b, a + b, a + 1, a - 1], '개'), w: `과일은 ${fruit.join(', ')}이므로 ${a}개예요.` }; },
  (r) => { const [names, counts] = tally(r); const top = Math.max(...counts); const i = counts.indexOf(top); return { q: `${list(names, counts)}|가장 많은 학생이 좋아하는 색은?`, c: [names[i], ...names.filter((_, k) => k !== i)], w: `수가 가장 큰 ${top}명이 좋아하는 색은 ${names[i]}이에요.` }; },
  (r) => { const [names, counts] = tally(r); const low = Math.min(...counts); const i = counts.indexOf(low); return { q: `${list(names, counts)}|가장 적은 학생이 좋아하는 색은?`, c: [names[i], ...names.filter((_, k) => k !== i)], w: `수가 가장 작은 ${low}명이 좋아하는 색은 ${names[i]}이에요.` }; },
  (r) => { const [names, counts] = tally(r); const all = counts.reduce((x, y) => x + y, 0); return { q: `${list(names, counts)}|조사한 학생은 모두 몇 명일까요?`, c: nums(all, [all - counts[3], all + 1, all - 1, all + 10], '명'), w: `${counts.join(' + ')} = ${all}` }; },
  (r) => { const [names, counts] = tally(r); const order = [0, 1, 2, 3].sort((x, y) => counts[y] - counts[x]); const [x, y] = [order[0], order[3]]; const d = counts[x] - counts[y]; return { q: `${list(names, counts)}|${names[x]}을 좋아하는 학생은 ${names[y]}을 좋아하는 학생보다 몇 명 더 많을까요?`, c: nums(d, [counts[x] + counts[y], d + 1, d - 1, counts[y]], '명'), w: `${counts[x]} - ${counts[y]} = ${d}` }; },
];
function tally(r) {
  const names = r.shuffle(['빨간색', '노란색', '파란색', '초록색', '분홍색']).slice(0, 4);
  return [names, r.shuffle([2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 4)];
}
const list = (names, counts) => names.map((n, i) => `${n} ${counts[i]}명`).join(', ');

const again = (a, n) => Array(n).fill(a).join(' + ');
const TIMES = [
  (r) => { const a = r.int(2, 5); const b = r.int(3, 6); return { q: '구슬은 모두 몇 개일까요?', f: `dots:${b}:${a}`, c: nums(a * b, [a + b, a * b + a, a * b - a, a * b + 1], '개'), w: `${a}개씩 ${b}줄이므로 ${again(a, b)} = ${a * b}이에요.`.replace(/([2459])이에요/, '$1예요') }; },
  (r) => { const a = r.int(2, 6); const b = r.int(3, 6); return { q: `${a}개씩 ${b}묶음은 모두 몇 개일까요?`, c: nums(a * b, [a + b, a * b + a, a * b - a], '개'), w: `${again(a, b)} = ${a * b}` }; },
  (r) => { const a = r.int(2, 6); const b = r.int(3, 5); return { q: `${again(a, b)}${jo(a, '을', '를')} 곱셈식으로 나타낸 것은?`, c: [`${a} × ${b}`, `${a} + ${b}`, `${a} × ${b + 1}`, `${a} × ${b - 1}`], w: `${a}${jo(a, '을', '를')} ${b}번 더했으므로 ${a} × ${b}예요.`.replace(/([13678])예요/, '$1이에요') }; },
  (r) => { const a = r.int(2, 6); const b = r.int(4, 5); return { q: `${a} × ${b}${jo(b, '을', '를')} 덧셈식으로 나타낸 것은?`, c: [again(a, b), `${a} + ${b}`, again(a, b + 1), again(a, b - 1)], w: `${a} × ${b}${jo(b, '은', '는')} ${a}${jo(a, '을', '를')} ${b}번 더한 것과 같아요.` }; },
  (r) => { const a = r.int(2, 7); const b = r.int(2, 6); return { q: `${a}의 ${b}배는 얼마일까요?`, c: nums(a * b, [a + b, a * b + a, a * b - a, a * b + 1]), w: `${again(a, b)} = ${a * b}` }; },
  (r) => { const a = r.int(2, 6); const b = r.int(3, 6); return { q: `사탕 ${a * b}개를 ${a}개씩 묶으면 몇 묶음일까요?`, c: nums(b, [b + 1, b - 1, a * b - a, b + 2], '묶음'), w: `${a}개씩 ${b}묶음이면 ${a * b}개예요.` }; },
  (r) => { const a = r.int(2, 6); const b = r.int(3, 6); return { q: `${a * b}${jo(a * b, '은', '는')} ${a}의 몇 배일까요?`, c: nums(b, [b + 1, b - 1, b + 2], '배'), w: `${a}${jo(a, '을', '를')} ${b}번 더하면 ${a * b}${jo(a * b, '이', '가')} 돼요.` }; },
  (r) => { const a = r.int(2, 6); const b = r.int(3, 6); const [plate, thing] = r.pick([['접시', '사과'], ['봉지', '빵'], ['상자', '귤']]); return { q: `한 ${plate}에 ${thing}${/[빵귤]/.test(thing) ? '이' : '가'} ${a}개씩 있어요. ${plate} ${b}개에는 모두 몇 개일까요?`, c: nums(a * b, [a + b, a * b + a, a * b - a], '개'), w: `${a} × ${b} = ${a * b}` }; },
  (r) => { const [ride, k] = r.pick([['두발자전거', 2], ['세발자전거', 3], ['자동차', 4]]); const b = r.int(3, 6); return { q: `바퀴가 ${k}개인 ${ride}가 ${b}대 있어요. 바퀴는 모두 몇 개일까요?`, c: nums(k * b, [k + b, k * b + k, k * b - k], '개'), w: `${k}개씩 ${b}대이므로 ${k} × ${b} = ${k * b}` }; },
  (r) => { const [n, same, diff] = r.pick([[12, ['3 × 4', '4 × 3', '2 × 6'], '3 × 5'], [18, ['3 × 6', '6 × 3', '2 × 9'], '4 × 4'], [16, ['2 × 8', '4 × 4', '8 × 2'], '3 × 5'], [24, ['4 × 6', '3 × 8', '6 × 4'], '5 × 5']]); return { q: `계산 결과가 ${n}${jo(n, '이', '가')} 아닌 것은?`, c: [diff, ...same], w: `${diff} = ${diff.split(' × ').reduce((x, y) => x * y)}이고, 나머지는 모두 ${n}${jo(n, '이에요', '예요')}.` }; },
];

export default [
  { from: 1, to: 8, name: '세 자리 수', make: NUMBERS },
  { from: 9, to: 15, name: '여러 가지 도형', make: SHAPES },
  { from: 16, to: 27, name: '덧셈과 뺄셈', make: ADDSUB },
  { from: 28, to: 34, name: '길이 재기', make: LENGTH },
  { from: 35, to: 40, name: '분류하기', make: SORT },
  { from: 41, to: 48, name: '곱셈', make: TIMES },
];
