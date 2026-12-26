// 부모 API: 과제 등록·수정·삭제, 현재 쪽 고치기, 하루 쉬기.
import { json, readJson } from '../http.js';
import { LIMITS, badInput, notFound, cleanText } from '../rules.js';
import { kstDate, isDate, addDays } from '../dates.js';
import { replanOpenItems } from '../days.js';
import { progressOf, isFinished } from '../planner.js';
import { findKid } from '../access.js';

const PROOFS = ['check', 'photo', 'note'];
const MAX_ACTIVE_TASKS = 30;
const MAX_NO = 99999;
const MAX_PER_DAY = 999;

const intIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

async function findTask(env, familyId, id) {
  const task = await env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND family_id = ? AND active = 1').bind(id, familyId).first();
  if (!task) throw notFound();
  return task;
}

async function doneItemsOf(env, kidId) {
  const { results } = await env.DB.prepare(
    'SELECT task_id, no_to, done_at FROM day_items WHERE kid_id = ? AND done_at IS NOT NULL AND no_to IS NOT NULL',
  ).bind(kidId).all();
  return results;
}

// 화면에 내보내는 과제 모양. current는 다음에 나올 번호(일반 과제는 null).
export function publicTask(task, doneItems) {
  const ranged = task.kind !== 'plain';
  return {
    id: task.id, kidId: task.kid_id, kind: task.kind, title: task.title, subject: task.subject,
    weekdays: String(task.weekdays).split(',').filter(Boolean).map(Number), proof: task.proof,
    unit: task.unit, perDay: task.per_day, lastNo: task.last_no, courseId: task.course_id,
    current: ranged ? progressOf(task, doneItems) + 1 : null, finished: isFinished(task, doneItems), sort: task.sort,
  };
}

export function parseWeekdays(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 7) throw badInput('요일을 하나 이상 골라 주세요');
  if (!value.every((d) => intIn(d, 1, 7)) || new Set(value).size !== value.length) throw badInput('요일이 올바르지 않아요');
  return [...value].sort((a, b) => a - b).join(',');
}

function parseCommon(body) {
  const title = cleanText(body.title, LIMITS.taskTitle);
  if (!title) throw badInput('과제 이름은 1~60자로 적어 주세요');
  let subject = '';
  if (body.subject != null && body.subject !== '') {
    subject = cleanText(body.subject, LIMITS.subject);
    if (!subject) throw badInput('과목은 10자까지 적을 수 있어요');
  }
  if (!PROOFS.includes(body.proof)) throw badInput('인증 방식을 골라 주세요');
  return { title, subject, weekdays: parseWeekdays(body.weekdays), proof: body.proof };
}

function parseRange(body) {
  let unit = '쪽';
  if (body.unit != null && body.unit !== '') {
    unit = cleanText(body.unit, LIMITS.unit);
    if (!unit) throw badInput('단위는 4자까지 적을 수 있어요');
  }
  if (!intIn(body.perDay, 1, MAX_PER_DAY)) throw badInput('하루 분량은 1 이상의 숫자로 적어 주세요');
  const lastNo = body.lastNo == null || body.lastNo === '' ? null : body.lastNo;
  if (lastNo !== null && !intIn(lastNo, 1, MAX_NO)) throw badInput('마지막 번호가 올바르지 않아요');
  return { unit, perDay: body.perDay, lastNo };
}

async function list(env, familyId, url) {
  const kid = await findKid(env, familyId, url.searchParams.get('kid'));
  const { results } = await env.DB.prepare('SELECT * FROM tasks WHERE kid_id = ? AND active = 1 ORDER BY sort, id').bind(kid.id).all();
  const doneItems = await doneItemsOf(env, kid.id);
  return json({ tasks: results.map((t) => publicTask(t, doneItems)) });
}

async function create(request, env, familyId, now) {
  const body = await readJson(request);
  if (body.kind !== 'plain' && body.kind !== 'progress') throw badInput('과제 종류를 골라 주세요');
  const common = parseCommon(body);
  let range = { unit: null, perDay: null, lastNo: null }; let start = null;
  if (body.kind === 'progress') {
    range = parseRange(body);
    if (!intIn(body.start, 1, MAX_NO)) throw badInput('시작 번호는 1 이상의 숫자로 적어 주세요');
    if (range.lastNo !== null && range.lastNo < body.start) throw badInput('마지막 번호는 시작 번호보다 커야 해요');
    start = body.start;
  }
  let kid;
  try { kid = await findKid(env, familyId, body.kid); } catch { throw badInput('아이를 골라 주세요'); }
  const stats = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(sort), 0) AS top FROM tasks WHERE kid_id = ? AND active = 1').bind(kid.id).first();
  if (stats.n >= MAX_ACTIVE_TASKS) throw badInput('과제는 30개까지 만들 수 있어요');
  const stamp = now.toISOString();
  const r = await env.DB.prepare(
    `INSERT INTO tasks (family_id, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?)`,
  ).bind(familyId, kid.id, body.kind, common.title, common.subject, common.weekdays, common.proof, range.unit, start, range.perDay, range.lastNo,
    stamp, stats.top + 1, stamp).run();
  await replanOpenItems(env, kid.id, kstDate(now));
  const task = await findTask(env, familyId, r.meta.last_row_id);
  return json({ task: publicTask(task, []) });
}

async function update(request, env, familyId, now, id) {
  const task = await findTask(env, familyId, id);
  const body = await readJson(request);
  if (task.kind === 'ebs') {
    // EBS 과제는 강좌에서 온 것이라 요일만 고칠 수 있다.
    await env.DB.prepare('UPDATE tasks SET weekdays = ? WHERE id = ?').bind(parseWeekdays(body.weekdays), id).run();
  } else {
    const common = parseCommon(body);
    if (task.kind === 'progress') {
      const range = parseRange(body);
      await env.DB.prepare('UPDATE tasks SET title = ?, subject = ?, weekdays = ?, proof = ?, unit = ?, per_day = ?, last_no = ? WHERE id = ?')
        .bind(common.title, common.subject, common.weekdays, common.proof, range.unit, range.perDay, range.lastNo, id).run();
    } else {
      await env.DB.prepare('UPDATE tasks SET title = ?, subject = ?, weekdays = ?, proof = ? WHERE id = ?')
        .bind(common.title, common.subject, common.weekdays, common.proof, id).run();
    }
  }
  await replanOpenItems(env, task.kid_id, kstDate(now));
  return json({ task: publicTask(await findTask(env, familyId, id), await doneItemsOf(env, task.kid_id)) });
}

// 지우기는 꺼 두는 것이다(지난 기록은 남는다).
async function remove(env, familyId, now, id) {
  const task = await findTask(env, familyId, id);
  await env.DB.prepare('UPDATE tasks SET active = 0 WHERE id = ?').bind(id).run();
  await replanOpenItems(env, task.kid_id, kstDate(now));
  return json({ ok: true });
}

// 현재 쪽 고치기: 지금부터 그 번호에서 다시 시작한다.
async function position(request, env, familyId, now, id) {
  const task = await findTask(env, familyId, id);
  const { start } = await readJson(request);
  if (task.kind === 'plain') throw badInput('진도가 있는 과제만 고칠 수 있어요');
  if (!intIn(start, 1, task.last_no ?? MAX_NO)) throw badInput('번호가 올바르지 않아요');
  await env.DB.prepare('UPDATE tasks SET base_start = ?, base_set_at = ? WHERE id = ?').bind(start, now.toISOString(), id).run();
  await replanOpenItems(env, task.kid_id, kstDate(now));
  return json({ task: publicTask(await findTask(env, familyId, id), await doneItemsOf(env, task.kid_id)) });
}

async function listSkips(env, familyId, url, now) {
  const kid = await findKid(env, familyId, url.searchParams.get('kid'));
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.date, s.task_id, t.title FROM skips s LEFT JOIN tasks t ON t.id = s.task_id
      WHERE s.kid_id = ? AND s.date >= ? ORDER BY s.date, s.id`,
  ).bind(kid.id, addDays(kstDate(now), -1)).all();
  return json({ skips: results.map((s) => ({ id: s.id, date: s.date, taskId: s.task_id, title: s.title })) });
}

async function addSkip(request, env, familyId, now) {
  const body = await readJson(request);
  if (!isDate(body.date)) throw badInput('날짜가 올바르지 않아요');
  let kid;
  try { kid = await findKid(env, familyId, body.kid); } catch { throw badInput('아이를 골라 주세요'); }
  let taskId = null;
  if (body.taskId != null) {
    const task = intIn(body.taskId, 1, 1e12) ? await env.DB.prepare('SELECT id FROM tasks WHERE id = ? AND kid_id = ?').bind(body.taskId, kid.id).first() : null;
    if (!task) throw badInput('과제를 골라 주세요');
    taskId = task.id;
  }
  await env.DB.prepare('INSERT OR IGNORE INTO skips (family_id, kid_id, task_id, date) VALUES (?, ?, ?, ?)').bind(familyId, kid.id, taskId, body.date).run();
  if (body.date === kstDate(now)) await replanOpenItems(env, kid.id, body.date);
  return json({ ok: true });
}

async function removeSkip(env, familyId, now, id) {
  const skip = await env.DB.prepare('SELECT id, kid_id, date FROM skips WHERE id = ? AND family_id = ?').bind(id, familyId).first();
  if (!skip) throw notFound();
  await env.DB.prepare('DELETE FROM skips WHERE id = ?').bind(id).run();
  if (skip.date === kstDate(now)) await replanOpenItems(env, skip.kid_id, skip.date);
  return json({ ok: true });
}

// familyId 는 로그인 표에서 온 값이다(요청에 실려 온 값이 아니다).
export async function handleParentTasks(request, env, url, now, { familyId }) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/tasks') return list(env, familyId, url);
  if (key === 'POST /api/parent/tasks') return create(request, env, familyId, now);
  if (key === 'GET /api/parent/skips') return listSkips(env, familyId, url, now);
  if (key === 'POST /api/parent/skips') return addSkip(request, env, familyId, now);
  let m = /^\/api\/parent\/tasks\/(\d{1,12})$/.exec(url.pathname);
  if (m && request.method === 'PUT') return update(request, env, familyId, now, Number(m[1]));
  if (m && request.method === 'DELETE') return remove(env, familyId, now, Number(m[1]));
  m = /^\/api\/parent\/tasks\/(\d{1,12})\/position$/.exec(url.pathname);
  if (m && request.method === 'POST') return position(request, env, familyId, now, Number(m[1]));
  m = /^\/api\/parent\/skips\/(\d{1,12})$/.exec(url.pathname);
  if (m && request.method === 'DELETE') return removeSkip(env, familyId, now, Number(m[1]));
  return null;
}
