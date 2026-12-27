// 퀴즈 문제은행: 단원이 실제 강의와 맞는지, 모든 문제의 모양이 바른지, 계산으로 만든 답이 맞는지 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSES, hasQuiz, makeQuiz } from '../src/quiz/bank.js';
import { rngOf } from '../src/quiz/rng.js';
import { EBS_COURSE_URL } from '../src/planner.js';
import { lectureParts, splitLectureLabel } from '../src/lectures.js';
import lectures from '../src/data/ebs-lectures.js';

const units = Object.entries(COURSES).flatMap(([id, list]) => list.map((unit) => ({ id, unit })));
const bare = (s) => s.normalize('NFC').toLowerCase().replace(/&amp;/g, '&').replace(/[^0-9a-z가-힣]/g, '');

test('단원의 이름과 강의 번호가 EBS의 실제 강의와 맞고, 번호가 있는 모든 강의에 빈틈없이 있다', () => {
  for (const [id, list] of Object.entries(COURSES)) {
    const nos = lectures[id].names.map(splitLectureLabel).filter(Boolean).map((p) => p.no);
    const covered = list.flatMap((u) => Array.from({ length: u.to - u.from + 1 }, (_, i) => u.from + i));
    assert.deepEqual([...covered].sort((a, b) => a - b), [...new Set(nos)].sort((a, b) => a - b), id);
    for (const u of list) {
      for (const part of lectureParts(EBS_COURSE_URL + id, u.from, u.to)) {
        assert.ok(bare(part.name).includes(bare(u.name)), `${id} ${part.no}강 "${part.name}" 에 "${u.name}" 이 없다`);
      }
    }
  }
});

// 값이 같은 보기(0.5 와 {1/2} 같은)를 찾기 위해 수로 바꾼다. 수가 아니면 글 그대로 견준다.
const FRAC = /^(\d+)?\{(\d+)\/(\d+)\}$/;
const valueOf = (text) => {
  const t = text.replace(/\s*(cm³|cm²|m³|cm|m|L|kg|개|명|쪽|장|묶음|배|%)$/, '');
  const f = FRAC.exec(t);
  if (f) return Number(f[1] || 0) + Number(f[2]) / Number(f[3]);
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : text;
};
const FIGURE = /^(shape:[03456]|ruler:\d+:\d+|dots:\d+:\d+|prism:[3-6]|pyramid:[3-6]|box:\d+:\d+:\d+|(band|pie):[가-힣]+=\??\d+(,[가-힣]+=\??\d+){3})$/;
function checkShape(p, where) {
  const at = `${where} "${p.q}"`;
  assert.ok(p.q.length >= 4 && p.q.length <= 130, `문제 길이 ${at}`);
  assert.ok(p.q.split('|').length <= 2 && !p.q.startsWith('|') && !p.q.endsWith('|'), `지문 나눔 ${at}`);
  assert.ok(p.w.length >= 6 && p.w.length <= 110, `풀이 길이 ${at}`);
  assert.ok(p.c.length === 3 || p.c.length === 4, `보기 수 ${at}`);
  assert.equal(new Set(p.c.map((c) => c.replace(/\s+/g, ' '))).size, p.c.length, `같은 보기 ${at} ${p.c}`);
  const values = p.c.map(valueOf);
  assert.equal(new Set(values).size, p.c.length, `값이 같은 보기 ${at} ${p.c}`);
  for (const text of [p.q, p.w, ...p.c]) {
    assert.ok(!/undefined|NaN|null|Infinity|\[object/.test(text), `${at}: ${text}`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(text), `이모지 ${at}`);
    assert.equal(text, text.trim(), `빈칸 ${at}`);
    for (const m of text.match(/\{[^}]*\}?/g) || []) assert.match(m, /^\{\d+\/\d+\}$/, `분수 표시 ${at}`);
  }
  for (const c of p.c) assert.ok(c.length >= 1 && c.length <= 44, `보기 길이 ${at}: ${c}`);
  if (p.f !== undefined) assert.match(p.f, FIGURE, `그림 ${at}`);
}

test('글로 지은 문제는 모두 모양이 바르고, 한 강좌 안에 같은 문제가 없다', () => {
  for (const [id, list] of Object.entries(COURSES)) {
    const seen = new Set();
    for (const u of list) {
      if (!u.pool) continue;
      for (const [q, w, ...c] of u.pool) {
        checkShape({ q, w, c }, `${id} ${u.name}`);
        if (u.mix) continue; // 단원 마무리는 앞의 문제를 다시 낸다
        assert.ok(!seen.has(q), `${id} 같은 문제 "${q}"`); seen.add(q);
      }
    }
  }
});

// 화면에 적힌 식을 따로 계산해 본다(문제를 만든 코드와 다른 길로 정답을 확인한다). 분수로 계산해 오차가 없다.
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const ratio = (n, d) => { const g = gcd(n, d) || 1; return [n / g, d / g]; };
const parse = (token) => {
  const f = FRAC.exec(token);
  if (f) return ratio(Number(f[1] || 0) * Number(f[3]) + Number(f[2]), Number(f[3]));
  const [a, b = ''] = token.split('.');
  return ratio(Number(a + b), 10 ** b.length);
};
const OPS = { '+': ([a, b], [c, d]) => ratio(a * d + c * b, b * d), '-': ([a, b], [c, d]) => ratio(a * d - c * b, b * d), '×': ([a, b], [c, d]) => ratio(a * c, b * d), '÷': ([a, b], [c, d]) => ratio(a * d, b * c) };
function evaluate(text) {
  const t = text.trim().split(' ');
  let v = parse(t[0]);
  for (let i = 1; i < t.length; i += 2) v = OPS[t[i]](v, parse(t[i + 1]));
  return v;
}
const NUM = '(?:\\d*\\{\\d+/\\d+\\}|\\d+(?:\\.\\d+)?)';
const EXPR = new RegExp(`^${NUM}(?: [-+×÷] ${NUM})+$`);
// 글 안의 "식 = 식 = 값"을 모두 찾아 양쪽이 같은지 본다. 괄호는 먼저 계산해 둔다. 확인한 등식의 수를 돌려준다.
const SIDE = `${NUM}(?: [-+×÷] ${NUM})*`;
const CHAIN = new RegExp(`${SIDE}(?: = ${SIDE})+`, 'g');
function checkEquations(text, where) {
  const flat = text.replace(/\(([^()]+)\)/g, (m, inner) => { if (!EXPR.test(inner)) return m; const [n, d] = evaluate(inner); return `{${n}/${d}}`; });
  let n = 0;
  for (const [chain] of flat.matchAll(CHAIN)) {
    const [first, ...rest] = chain.split(' = ').map(evaluate);
    for (const v of rest) { assert.deepEqual(v, first, `${where} "${chain}"`); n += 1; }
  }
  return n;
}
const plain = (c) => c.replace(/\s*(cm³|cm²|m³|cm|m|L|kg|개|명|쪽|장|묶음|배|%)$/, '');

test('수학 문제는 숫자를 바꿔 여러 번 만들어도 모양이 바르고, 식의 답이 따로 계산한 값과 같다', () => {
  let checked = 0;
  for (const { id, unit } of units) {
    if (!unit.make) continue;
    unit.make.forEach((make, i) => {
      for (let n = 0; n < 400; n += 1) {
        const p = make(rngOf(`${id}-${unit.name}-${i}-${n}`));
        const where = `${id} ${unit.name} ${i}번`;
        checkShape(p, where);
        const [ask, given] = [p.q.split('|').at(-1), p.q.split('|').length === 2 ? p.q.split('|')[1] : p.q];
        const direct = /^(.*) = \?$/.exec(ask) || /^(.*)의 몫을 (?:분수|소수)로 나타내면\?$/.exec(ask);
        if (direct && EXPR.test(direct[1])) { assert.deepEqual(evaluate(direct[1]), parse(p.c[0]), `${where} ${p.q} ${p.c[0]}`); checked += 1; }
        if (given.includes('□') && given.includes(' = ') && !given.includes('.. ')) {
          const [left, right] = given.replace('□', plain(p.c[0])).split(' = ');
          assert.deepEqual(evaluate(left), evaluate(right), `${where} ${p.q} ${p.c[0]}`); checked += 1;
        }
        // 풀이 안의 "식 = 값"도 모두 맞아야 한다.
        checked += checkEquations(p.w, `${where} 풀이`);
      }
    });
  }
  assert.ok(checked > 10000, `확인한 식 ${checked}개`);
});

test('모든 강의에 서로 다른 세 문제가 나오고, 단원의 문제를 빠짐없이 쓴다', () => {
  for (const { id, unit } of units) {
    const used = new Set();
    for (let no = unit.from; no <= unit.to; no += 1) {
      const quiz = makeQuiz(id, no, no, `s${no}`);
      assert.equal(quiz.length, 3, `${id} ${no}강`);
      assert.equal(new Set(quiz.map((p) => p.q + (p.f || ''))).size, 3, `${id} ${no}강 같은 문제`);
      for (const p of quiz) {
        assert.deepEqual(Object.keys(p).sort(), p.f ? ['a', 'c', 'f', 'q', 'w'] : ['a', 'c', 'q', 'w']);
        assert.ok(Number.isInteger(p.a) && p.a >= 0 && p.a < p.c.length);
        used.add(p.q);
        const from = unit.pool && unit.pool.find(([q]) => q === p.q);
        if (from) assert.equal(p.c[p.a], from[2], '보기를 섞은 뒤에도 정답 자리가 맞다');
      }
    }
    if (unit.pool && !unit.mix) assert.equal(used.size, unit.pool.length, `${id} ${unit.name}: 한 번도 안 나오는 문제가 있다`);
  }
});

test('같은 씨앗이면 같은 퀴즈, 다른 씨앗이면 보기의 차례나 숫자가 달라지고 정답이 한 자리에 몰리지 않는다', () => {
  assert.deepEqual(makeQuiz('100006191', 20, 20, 'a'), makeQuiz('100006191', 20, 20, 'a'));
  assert.notDeepEqual(makeQuiz('100006191', 20, 20, 'a'), makeQuiz('100006191', 20, 20, 'b'));
  const at = [0, 0, 0, 0];
  for (let i = 0; i < 400; i += 1) for (const p of makeQuiz('100007151', 5, 5, `n${i}`)) at[p.a] += 1;
  for (const n of at) assert.ok(n > 200, `정답 자리 ${at}`); // 고르면 300 안팎
});

test('하루에 두 강을 보면 두 강에서 섞어 세 문제를 낸다', () => {
  const quiz = makeQuiz('10029515', 1, 2, 'x'); // 1강 Rabbits, 2강 Dogs
  assert.equal(quiz.length, 3);
  assert.ok(quiz.some((p) => /rabbit/i.test(p.q)) && quiz.some((p) => /dog/i.test(p.q)));
});

test('방학생활처럼 퀴즈를 준비하지 않은 강좌와 없는 강의 번호에는 퀴즈가 없다', () => {
  assert.equal(hasQuiz('100006141', 1, 1), false); assert.equal(makeQuiz('100006141', 1, 1, 'x'), null);
  assert.equal(hasQuiz('100006190', 57, 57), false); assert.equal(hasQuiz('100006190', null, null), false);
  assert.equal(hasQuiz('constructor', 1, 1), false); assert.equal(hasQuiz(null, 1, 1), false);
  assert.equal(hasQuiz('100006190', 1, 1), true);
});

// 2022 개정 교육과정에서 다른 학년·학기로 옮겨진 내용: 오각형·육각형(3~4학년), 계절의 변화(6학년 2학기), 그림그래프(3~4학년)
test('그 학기에 배우지 않는 내용은 묻지 않고, 읽을 글은 물음 앞에 온다', () => {
  const LATER = { 100006191: /오각형|육각형|shape:[56]/, 100007151: /태양 고도|남중|자전축이 기울|계절이 변하는|기온/, 100007147: /그림그래프에서/ };
  for (const [id, list] of Object.entries(COURSES)) for (const u of list) {
    const problems = u.pool ? u.pool.map(([q, w, ...c]) => ({ q, w, c })) : u.make.flatMap((make, i) => Array.from({ length: 40 }, (_, n) => make(rngOf(`${u.name}-${i}-${n}`))));
    for (const p of problems) {
      if (LATER[id]) assert.doesNotMatch([p.q, p.w, p.f, ...p.c].join(' '), LATER[id], `${id} ${u.name}`);
      assert.doesNotMatch(p.q, /(까요|것은|수는)\?\|/, `${id} ${p.q}`);
    }
  }
});
