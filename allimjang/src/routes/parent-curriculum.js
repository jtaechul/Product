// 부모 API: EBS 커리큘럼 제안 보기·적용, 강좌 목록 찾기.
import { json, readJson } from '../http.js';
import { badInput } from '../rules.js';
import { kstDate } from '../dates.js';
import { progressOf, isFinished } from '../planner.js';
import { proposeCurriculum, applyCurriculum, targetTerm, DEFAULT_DIRECTION, EVERY_DAY } from '../curriculum.js';
import catalog from '../data/ebs-catalog.js';
import rules from '../data/ebs-rules.js';
import { findKid } from '../access.js';

const SUBJECTS = ['국어', '수학', '영어', '사회', '과학', '방학생활', '기타'];
const MAX_SLOTS = 70; // 7요일 × 강좌 10개
const MAX_PER_DAY = 6;
const monthOf = (now) => Number(kstDate(now).slice(5, 7));

function parseWeekdayList(text) {
  if (text == null || text === '') return EVERY_DAY;
  const days = String(text).split(',').map(Number);
  if (days.length > 7 || !days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) throw badInput('요일이 올바르지 않아요');
  return days;
}

// 하루 강의 수(평일, 주말). 비워 두면 평일은 학년 묶음의 기본값, 주말은 평일의 절반을 쓴다.
function parsePerDay(text) {
  if (text == null || text === '') return undefined;
  if (!/^\d$/.test(text) || Number(text) < 1 || Number(text) > MAX_PER_DAY) throw badInput('하루 강의 수가 올바르지 않아요');
  return Number(text);
}

async function currentOf(env, kidId) {
  const { results: tasks } = await env.DB.prepare("SELECT * FROM tasks WHERE kid_id = ? AND kind = 'ebs' AND active = 1 ORDER BY sort, id").bind(kidId).all();
  const { results: doneItems } = await env.DB.prepare(
    'SELECT task_id, no_to, done_at FROM day_items WHERE kid_id = ? AND done_at IS NOT NULL AND no_to IS NOT NULL',
  ).bind(kidId).all();
  return tasks.map((t) => ({
    taskId: t.id, courseId: t.course_id, title: t.title, subject: t.subject,
    weekdays: String(t.weekdays).split(',').filter(Boolean).map(Number),
    done: Math.max(0, progressOf(t, doneItems)), lectures: t.last_no, finished: isFinished(t, doneItems),
  }));
}

async function view(env, familyId, url, now) {
  const kid = await findKid(env, familyId, url.searchParams.get('kid'));
  const direction = url.searchParams.get('direction') || DEFAULT_DIRECTION;
  if (direction !== 'review' && direction !== 'preview') throw badInput('방향이 올바르지 않아요');
  const weekdays = parseWeekdayList(url.searchParams.get('weekdays'));
  const perDay = parsePerDay(url.searchParams.get('perDay'));
  const weekendPerDay = parsePerDay(url.searchParams.get('weekendPerDay'));
  const { grade } = kid;
  const month = monthOf(now);
  const proposal = grade ? proposeCurriculum({ grade, direction, month, weekdays, perDay, weekendPerDay, catalog, rules }) : null;
  const terms = grade ? { preview: targetTerm(grade, 'preview', month), review: targetTerm(grade, 'review', month) } : null; // 방향마다 실제로 볼 학년과 학기
  return json({ grade, current: await currentOf(env, kid.id), terms, proposal });
}

async function apply(request, env, familyId, now) {
  const body = await readJson(request, 20000);
  let kid;
  try { kid = await findKid(env, familyId, body.kid); } catch { throw badInput('아이를 골라 주세요'); }
  if (!Array.isArray(body.slots) || body.slots.length > MAX_SLOTS) throw badInput('주간 계획이 올바르지 않아요');
  const courses = new Map();
  for (const slot of body.slots) {
    if (!slot || !Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7 || typeof slot.courseId !== 'string') {
      throw badInput('주간 계획이 올바르지 않아요');
    }
    if (courses.has(slot.courseId)) continue;
    // 강좌 정보는 보내온 값이 아니라 서버의 목록에서 가져온다.
    const found = catalog.find((c) => c.courseId === slot.courseId && c.grade === kid.grade) || catalog.find((c) => c.courseId === slot.courseId);
    if (!found) throw badInput('목록에 없는 강좌예요');
    courses.set(slot.courseId, found);
  }
  const slots = body.slots.map(({ weekday, courseId }) => ({ weekday, courseId }));
  await applyCurriculum(env, kid.id, { courses: [...courses.values()], slots }, now);
  return json({ current: await currentOf(env, kid.id) });
}

function search(url) {
  const grade = Number(url.searchParams.get('grade'));
  const subject = url.searchParams.get('subject') || '';
  if (!Number.isInteger(grade) || grade < 1 || grade > 6 || !SUBJECTS.includes(subject)) throw badInput('학년과 과목을 골라 주세요');
  const old = (c) => rules.exclude.some((word) => c.title.includes(word));
  const list = catalog.filter((c) => c.grade === grade && c.subject === subject);
  return json({ courses: [...list.filter((c) => !old(c)), ...list.filter(old)] }); // 예전 강좌·평가·특강은 뒤로
}

export async function handleParentCurriculum(request, env, url, now, { familyId }) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/curriculum') return view(env, familyId, url, now);
  if (key === 'POST /api/parent/curriculum/apply') return apply(request, env, familyId, now);
  if (key === 'GET /api/parent/catalog') return search(url);
  return null;
}
