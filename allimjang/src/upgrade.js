// 이미 쓰고 있던 자료를 새 규칙에 맞춘다. 규칙마다 한 번만 실행하고 settings 에 표시를 남긴다.
import { getSettings, deleteSetting } from './db.js';
import { kstDate } from './dates.js';
import { replanOpenItems } from './days.js';
import { defaultPlan, applyCurriculum, weekendCount } from './curriculum.js';

const WEEKEND = 'weekend_plan'; // 주말에도 과제가 나오게 바꿨다는 표시(2026-12-26 사용자 결정)
const daysOf = (task) => String(task.weekdays).split(',').filter(Boolean).map(Number);

// 월~금에만 있던 EBS 강의를 주말에도 하게 한다.
// 자동 배정 그대로 쓰던 아이는 지금의 기본 계획으로 바꾸고, 부모가 강좌를 바꾼 아이는 평일은 그대로 두고 주말만 더한다. 진도는 바뀌지 않는다.
async function addWeekend(env, kid, now) {
  const { results: tasks } = await env.DB.prepare("SELECT id, course_id, weekdays FROM tasks WHERE kid_id = ? AND kind = 'ebs' AND active = 1 ORDER BY sort, id").bind(kid.id).all();
  if (tasks.length === 0 || tasks.some((t) => daysOf(t).some((d) => d >= 6))) return;
  const plan = kid.grade ? defaultPlan(kid.grade, now) : null;
  if (plan && tasks.every((t) => plan.courses.some((c) => c.courseId === t.course_id))) {
    await applyCurriculum(env, kid.id, plan, now);
    return;
  }
  const busiest = Math.max(...[1, 2, 3, 4, 5].map((d) => tasks.filter((t) => daysOf(t).includes(d)).length));
  const each = Math.min(weekendCount(busiest), tasks.length);
  const added = new Map(tasks.map((t) => [t.id, []]));
  let turn = 0;
  for (const day of [6, 7]) for (let n = 0; n < each; n += 1) { added.get(tasks[turn % tasks.length].id).push(day); turn += 1; }
  await env.DB.batch(tasks.map((t) => env.DB.prepare('UPDATE tasks SET weekdays = ? WHERE id = ?').bind([...daysOf(t), ...added.get(t.id)].join(','), t.id)));
  await replanOpenItems(env, kid.id, kstDate(now));
}

const checked = new WeakSet();

export async function upgradeData(env, now) {
  if (checked.has(env.DB)) return;
  if ((await getSettings(env))[WEEKEND] !== '1') {
    // 표시를 먼저 남긴 요청 하나만 옮긴다. 옮기다 실패하면 표시를 지워 다음 요청이 다시 하게 한다.
    const claim = await env.DB.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(WEEKEND, '1').run();
    if (claim.meta.changes === 1) {
      try {
        const { results: kids } = await env.DB.prepare('SELECT id, grade FROM kids').all();
        for (const kid of kids) await addWeekend(env, kid, now);
      } catch (e) { await deleteSetting(env, WEEKEND); throw e; }
    }
  }
  checked.add(env.DB);
}
