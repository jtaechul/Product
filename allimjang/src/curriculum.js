// EBS 주간 커리큘럼 제안과 적용. 제안은 입력과 출력만 있는 순수 함수다.
import { kstDate } from './dates.js';
import { replanOpenItems } from './days.js';
import catalog from './data/ebs-catalog.js';
import ebsRules from './data/ebs-rules.js';

const SUMMER = [7, 8];
// 한 주에 넣는 차례. 앞에서부터 채우고, 요일이 모자라면 뒤에서부터 줄인다(과목을 고루 넣은 뒤 국어·수학을 한 번 더).
const WEEK_PLAN = {
  low: ['국어', '수학', '방학생활', '국어', '수학'], // 1~2학년
  high: ['국어', '수학', '영어', '사회', '과학', '국어', '수학'], // 3~6학년
};
const MAX_PER_DAY = 2;

// 복습·예습 방향과 달에 따라 볼 학년·학기를 정한다.
export function targetTerm(grade, direction, month) {
  if (SUMMER.includes(month)) return { grade, semester: direction === 'preview' ? 2 : 1 };
  if (direction === 'preview' && grade < 6) return { grade: grade + 1, semester: 1 };
  return { grade, semester: 2 }; // 겨울 복습. 6학년의 예습도 복습으로 대신한다.
}

function pickCourse(subject, { grade, term, month, catalog, rules }) {
  const tier = grade <= 2 ? 'low' : 'high';
  const allowed = (c) => !rules.exclude.some((word) => c.title.includes(word));
  const rankIn = (list, test) => { const i = (list || []).findIndex(test); return i < 0 ? 99 : i; };
  let pool;
  if (subject === '방학생활') {
    // 방학생활은 지금 학년, 지금 계절의 것을 고른다.
    const season = SUMMER.includes(month) ? '여름' : '겨울';
    pool = catalog.filter((c) => c.grade === grade && c.subject === subject && allowed(c))
      .map((c, index) => ({ c, key: [c.title.includes(season) ? 0 : 1, index] }));
  } else {
    pool = catalog.filter((c) => c.grade === term.grade && c.subject === subject && allowed(c)
      && (c.semester === null || c.semester === term.semester))
      .map((c, index) => ({
        c,
        key: [rankIn(rules.preferTitles, (p) => c.title.startsWith(p)), rankIn(rules.prefer[tier], (p) => c.series === p),
          c.semester === term.semester ? 0 : 1, c.complete ? 0 : 1, index],
      }));
  }
  pool.sort((a, b) => { for (let i = 0; i < a.key.length; i += 1) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i]; return 0; });
  return pool.length ? pool[0].c : null;
}

// 학년·방향·요일에 맞는 주간 계획을 만든다. 하루 2개까지, 같은 날 같은 과목은 넣지 않는다.
export function proposeCurriculum({ grade, direction, month, weekdays, catalog, rules }) {
  const days = [...new Set(weekdays)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  if (days.length === 0) return { courses: [], slots: [] };
  const term = targetTerm(grade, direction, month);
  const plan = WEEK_PLAN[grade <= 2 ? 'low' : 'high'];
  const chosen = new Map();
  for (const subject of new Set(plan)) {
    const course = pickCourse(subject, { grade, term, month, catalog, rules });
    if (course) chosen.set(subject, course);
  }
  const sessions = plan.filter((subject) => chosen.has(subject)).slice(0, days.length * MAX_PER_DAY);

  const byDay = new Map(days.map((d) => [d, []]));
  sessions.forEach((subject, order) => {
    const earlier = days.filter((d) => byDay.get(d).some((s) => s.subject === subject));
    const gap = (d) => (earlier.length ? Math.min(...earlier.map((e) => Math.abs(e - d))) : 0);
    const open = days.filter((d) => byDay.get(d).length < MAX_PER_DAY && !earlier.includes(d));
    if (open.length === 0) return;
    // 덜 찬 날부터, 같은 과목의 앞 수업과 멀리 떨어진 날부터, 이른 요일부터.
    open.sort((a, b) => byDay.get(a).length - byDay.get(b).length || gap(b) - gap(a) || a - b);
    byDay.get(open[0]).push({ weekday: open[0], courseId: chosen.get(subject).courseId, subject, order });
  });
  const slots = days.flatMap((d) => byDay.get(d).sort((a, b) => a.order - b.order).map(({ weekday, courseId, subject }) => ({ weekday, courseId, subject })));
  const used = new Set(slots.map((s) => s.courseId));
  return { courses: [...chosen.values()].filter((c) => used.has(c.courseId)), slots };
}

// 제안을 그 아이의 EBS 과제로 만든다. 이어 가는 강좌와 전에 멈춘 강좌는 진도를 그대로 두고 요일만 바꾸며, 빠진 강좌는 멈춘다.
export async function applyCurriculum(env, kidId, proposal, now) {
  const daysOf = new Map();
  for (const slot of proposal.slots) {
    if (!daysOf.has(slot.courseId)) daysOf.set(slot.courseId, new Set());
    daysOf.get(slot.courseId).add(slot.weekday);
  }
  const weekdays = (courseId) => [...daysOf.get(courseId)].sort((a, b) => a - b).join(',');
  // 멈춰 둔 과제도 함께 본다: 같은 강좌를 다시 넣으면 새로 만들지 않고 되살려 진도를 잇는다(켜진 것, 최근 것 먼저).
  const { results: existing } = await env.DB.prepare("SELECT id, course_id, active FROM tasks WHERE kid_id = ? AND kind = 'ebs' ORDER BY active DESC, id DESC").bind(kidId).all();
  const top = await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS top FROM tasks WHERE kid_id = ?').bind(kidId).first('top');
  const stamp = now.toISOString();
  const kept = new Set();
  const stmts = [];
  for (const task of existing) {
    if (daysOf.has(task.course_id) && !kept.has(task.course_id)) {
      kept.add(task.course_id);
      stmts.push(env.DB.prepare('UPDATE tasks SET weekdays = ?, active = 1 WHERE id = ?').bind(weekdays(task.course_id), task.id));
    } else if (task.active) stmts.push(env.DB.prepare('UPDATE tasks SET active = 0 WHERE id = ?').bind(task.id));
  }
  proposal.courses.filter((c) => daysOf.has(c.courseId) && !kept.has(c.courseId)).forEach((course, i) => {
    stmts.push(env.DB.prepare(
      `INSERT INTO tasks (kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
       VALUES (?, 'ebs', ?, ?, ?, 'note', '강', 1, 1, ?, ?, ?, 1, ?, ?)`,
    ).bind(kidId, course.title.slice(0, 60).trim(), course.subject, weekdays(course.courseId), course.lectures, course.courseId, stamp, top + 1 + i, stamp));
  });
  if (stmts.length) await env.DB.batch(stmts);
  await replanOpenItems(env, kidId, kstDate(now));
}

// 학년이 처음 정해졌을 때: 그 학년의 강의를 복습 방향, 월~금으로 바로 배정한다. 부모가 나중에 EBS 탭에서 바꿀 수 있다.
export async function assignDefault(env, kidId, grade, now) {
  const proposal = proposeCurriculum({
    grade, direction: 'review', month: Number(kstDate(now).slice(5, 7)), weekdays: [1, 2, 3, 4, 5], catalog, rules: ebsRules,
  });
  await applyCurriculum(env, kidId, proposal, now);
  return proposal;
}
