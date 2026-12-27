// 퀴즈 문제 고르기: 강좌와 강의 번호로 그 단원의 문제 셋을 골라 보기를 섞는다. 저장과 채점은 src/quiz.js 가 맡는다.
import korean21 from './korean-2-1.js';
import math21 from './math-2-1.js';
import korean61 from './korean-6-1.js';
import math61 from './math-6-1.js';
import social61 from './social-6-1.js';
import science61 from './science-6-1.js';
import funreading from './funreading.js';
import { rngOf } from './rng.js';

export const PER_QUIZ = 3;

// EBS 강좌 번호 → 단원 목록 { from, to, name, pool(글로 지은 문제) 또는 make(숫자를 바꿔 만드는 문제), mix(단원 마무리) }
export const COURSES = {
  100006190: korean21, 100006191: math21,
  100007199: korean61, 100007147: math61, 100007149: social61, 100007151: science61, 10029515: funreading,
};

const unitOf = (courseId, no) => {
  if (typeof courseId !== 'string' || !Object.hasOwn(COURSES, courseId) || !Number.isInteger(no)) return null;
  return COURSES[courseId].find((u) => no >= u.from && no <= u.to) || null;
};

// 단원의 강의마다 낼 문제의 차례. 앞 강의에는 단원 앞부분의 문제만 나온다.
// 아직 안 쓴 문제를 먼저 쓰고, 모자라면 앞에서 가장 적게(같으면 가장 오래전에) 낸 문제로 복습한다.
function schedule(unit) {
  const size = (unit.pool || unit.make).length;
  const lectures = unit.to - unit.from + 1;
  if (unit.mix) { // 단원 마무리: 단원 전체에서 고르게 뽑는다
    return Array.from({ length: lectures }, (_, k) => Array.from({ length: PER_QUIZ }, (__, j) => Math.floor(((j * lectures + k) * size) / (PER_QUIZ * lectures))));
  }
  const times = Array(size).fill(0); const last = Array(size).fill(-1);
  return Array.from({ length: lectures }, (_, k) => {
    const open = Math.min(size, Math.max(PER_QUIZ, Math.ceil(((k + 1) * size) / lectures)));
    const picked = Array.from({ length: open }, (__, i) => i)
      .sort((a, b) => times[a] - times[b] || last[a] - last[b] || a - b).slice(0, PER_QUIZ);
    for (const i of picked) { times[i] += 1; last[i] = k; }
    return picked;
  });
}

function lecturesOf(courseId, from, to) {
  const out = [];
  if (!Number.isInteger(from) || !Number.isInteger(to) || to - from > 20) return out;
  for (let no = from; no <= to; no += 1) { const unit = unitOf(courseId, no); if (unit) out.push({ no, unit }); }
  return out;
}

export const hasQuiz = (courseId, from, to) => lecturesOf(courseId, from, to).length > 0;

// 문제 셋: [{ q 문제, f 그림(있을 때), c 보기, a 정답의 자리, w 풀이 }]. 퀴즈가 없는 강의면 null.
// 하루에 여러 강을 보면 강의마다 한 문제씩 돌아가며 고른다.
export function makeQuiz(courseId, from, to, seed) {
  const days = lecturesOf(courseId, from, to);
  if (days.length === 0) return null;
  const r = rngOf(seed);
  const plans = days.map(({ no, unit }) => ({ unit, order: schedule(unit)[no - unit.from] }));
  const taken = new Set(); const quiz = [];
  for (let j = 0; j < PER_QUIZ && quiz.length < PER_QUIZ; j += 1) {
    for (const { unit, order } of plans) {
      const key = `${unit.from}:${order[j]}`;
      if (quiz.length === PER_QUIZ || taken.has(key)) continue;
      taken.add(key);
      const made = unit.make ? unit.make[order[j]](r) : (([q, w, ...c]) => ({ q, w, c }))(unit.pool[order[j]]);
      const order2 = r.shuffle(made.c.map((_, i) => i));
      quiz.push({ q: made.q, ...(made.f ? { f: made.f } : {}), c: order2.map((i) => made.c[i]), a: order2.indexOf(0), w: made.w });
    }
  }
  return quiz;
}
