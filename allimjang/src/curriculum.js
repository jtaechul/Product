// EBS 주간 커리큘럼 제안과 적용. 제안은 입력과 출력만 있는 순수 함수다.
import { kstDate } from './dates.js';
import { replanOpenItems } from './days.js';
import catalog from './data/ebs-catalog.js';
import ebsRules from './data/ebs-rules.js';

const SUMMER = [7, 8];
// 과목을 넣는 차례. 앞의 두 과목(국어·수학)을 먼저 늘리고, 나머지는 돌아가며 늘린다.
const SUBJECT_ORDER = {
  low: ['국어', '수학', '방학생활'], // 1~2학년
  high: ['국어', '수학', '영어', '사회', '과학'], // 3~6학년
};
const MAIN_SUBJECTS = 2;

// 학년 묶음별 하루 EBS 강의 수(기본값). 만점왕 한 편이 약 30분이라 1시간 30분, 2시간, 2시간 30분쯤이다.
export function defaultPerDay(grade) {
  if (grade <= 2) return 3;
  return grade <= 4 ? 4 : 5;
}

// 주말에도 하되 줄여서 한다: 평일의 절반(올림). 평일 3·4·5개면 주말은 2·2·3개.
export const weekendCount = (perDay) => Math.ceil(perDay / 2);
export const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
const isWeekend = (weekday) => weekday >= 6;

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

// 과목별 주간 횟수. 모든 과목을 한 번씩 넣은 뒤 [국어, 수학, 나머지 중 하나]를 되풀이해 채운다. 한 과목은 하루 한 번까지.
function weeklyCounts(subjects, dayCount, total) {
  const counts = new Map(subjects.map((subject) => [subject, 0]));
  let left = total;
  const add = (subject) => {
    if (left === 0 || counts.get(subject) >= dayCount) return false;
    counts.set(subject, counts.get(subject) + 1); left -= 1;
    return true;
  };
  subjects.forEach(add);
  const mains = subjects.slice(0, MAIN_SUBJECTS);
  const others = subjects.slice(MAIN_SUBJECTS);
  let turn = 0;
  for (let added = true; left > 0 && added;) {
    added = mains.map(add).some(Boolean);
    for (let tries = 0; tries < others.length; tries += 1) {
      const subject = others[turn % others.length]; turn += 1;
      if (add(subject)) { added = true; break; }
    }
  }
  return counts;
}

// 학년·방향·요일·하루 강의 수에 맞는 주간 계획을 만든다. 같은 날 같은 과목은 넣지 않고, 평일끼리와 주말끼리는 같은 개수가 되게 놓는다.
export function proposeCurriculum({ grade, direction, month, weekdays, perDay, weekendPerDay, catalog, rules }) {
  const days = [...new Set(weekdays)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  const term = targetTerm(grade, direction, month);
  const chosen = new Map();
  for (const subject of SUBJECT_ORDER[grade <= 2 ? 'low' : 'high']) {
    const course = pickCourse(subject, { grade, term, month, catalog, rules });
    if (course) chosen.set(subject, course);
  }
  const subjects = [...chosen.keys()];
  const maxPerDay = subjects.length;
  const wanted = Number.isInteger(perDay) && perDay >= 1 ? perDay : defaultPerDay(grade);
  const each = Math.min(wanted, maxPerDay);
  const weekend = Math.min(Number.isInteger(weekendPerDay) && weekendPerDay >= 1 ? weekendPerDay : weekendCount(each), maxPerDay);
  if (days.length === 0 || each === 0) return { courses: [], slots: [], perDay: each, weekendPerDay: weekend, maxPerDay };

  const room = (d) => (isWeekend(d) ? weekend : each); // 그날 들어갈 강의 수
  const counts = weeklyCounts(subjects, days.length, days.reduce((sum, d) => sum + room(d), 0));
  const byDay = new Map(days.map((d) => [d, []]));
  // 많이 넣는 과목부터, 빈자리가 많은 날에 놓는다(같으면 그 과목의 다른 날과 멀리, 이른 요일부터). 이렇게 하면 모든 날이 꽉 찬다.
  const order = subjects.filter((subject) => counts.get(subject) > 0).sort((a, b) => counts.get(b) - counts.get(a) || subjects.indexOf(a) - subjects.indexOf(b));
  for (const subject of order) {
    const taken = [];
    for (let n = 0; n < counts.get(subject); n += 1) {
      const gap = (d) => (taken.length ? Math.min(...taken.map((e) => Math.abs(e - d))) : 0);
      const left = (d) => room(d) - byDay.get(d).length;
      const open = days.filter((d) => !taken.includes(d) && left(d) > 0);
      if (open.length === 0) break;
      open.sort((a, b) => left(b) - left(a) || gap(b) - gap(a) || a - b);
      taken.push(open[0]);
    }
    for (const d of taken) byDay.get(d).push({ weekday: d, courseId: chosen.get(subject).courseId, subject });
  }
  const rank = (slot) => subjects.indexOf(slot.subject);
  const slots = days.flatMap((d) => byDay.get(d).sort((a, b) => rank(a) - rank(b)));
  const used = new Set(slots.map((s) => s.courseId));
  return { courses: [...chosen.values()].filter((c) => used.has(c.courseId)), slots, perDay: each, weekendPerDay: weekend, maxPerDay };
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
      `INSERT INTO tasks (family_id, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
       SELECT family_id, id, 'ebs', ?, ?, ?, 'note', '강', 1, 1, ?, ?, ?, 1, ?, ? FROM kids WHERE id = ?`,
    ).bind(course.title.slice(0, 60).trim(), course.subject, weekdays(course.courseId), course.lectures, course.courseId, stamp, top + 1 + i, stamp, kidId));
  });
  if (stmts.length) await env.DB.batch(stmts);
  await replanOpenItems(env, kidId, kstDate(now));
}

// 학년에 맞는 기본 계획: 복습 방향, 날마다(주말은 줄여서), 학년 묶음의 기본 개수.
export function defaultPlan(grade, now) {
  return proposeCurriculum({
    grade, direction: 'review', month: Number(kstDate(now).slice(5, 7)), weekdays: EVERY_DAY, catalog, rules: ebsRules,
  });
}

// 학년이 처음 정해졌을 때 기본 계획을 바로 배정한다. 부모가 나중에 EBS 탭에서 바꿀 수 있다.
export async function assignDefault(env, kidId, grade, now) {
  const proposal = defaultPlan(grade, now);
  await applyCurriculum(env, kidId, proposal, now);
  return proposal;
}
