// 부모 API: 오늘 현황, 달력 기록, 도장 대신 찍기·지우기, 잠긴 날 풀기.
import { json, readJson } from '../http.js';
import { badInput, notFound } from '../rules.js';
import { kstDate, isDate } from '../dates.js';
import { openDays, stamp, unstamp, reopenDay, replanOpenItems, streaksOf, publicItem } from '../days.js';
import { findKid } from '../access.js';
import { quizReport, quizzesOf } from '../quiz.js';

const parentItem = (item, quizzes = []) => ({ ...publicItem(item), quiz: quizReport(item, quizzes), doneBy: item.done_by });

// 지난 날의 남아 있는 기록. 기록이 없으면 status 가 'none' 이다.
async function pastDays(env, kidIds, date) {
  if (kidIds.length === 0) return new Map();
  const found = await env.DB.batch(kidIds.flatMap((id) => [
    env.DB.prepare('SELECT status, reported_at FROM days WHERE kid_id = ? AND date = ?').bind(id, date),
    env.DB.prepare('SELECT * FROM day_items WHERE kid_id = ? AND date = ? ORDER BY sort, id').bind(id, date),
  ]));
  return new Map(kidIds.map((id, i) => {
    const row = found[i * 2].results[0];
    return [id, { status: row ? row.status : 'none', reportedAt: row ? row.reported_at : null, items: found[i * 2 + 1].results }];
  }));
}

// 오늘이면 아이가 앱을 열지 않았어도 과제를 배정해 보여 준다. 지난 날은 남아 있는 기록만 보여 준다.
async function overview(env, familyId, url, now) {
  const today = kstDate(now);
  const date = url.searchParams.get('date') || today;
  if (!isDate(date) || date > today) throw badInput('날짜가 올바르지 않아요');
  const { results: kids } = await env.DB.prepare('SELECT id, name, grade FROM kids WHERE family_id = ? ORDER BY id').bind(familyId).all();
  const ids = kids.map((k) => k.id);
  const days = date === today ? await openDays(env, ids, date) : await pastDays(env, ids, date);
  const streaks = await streaksOf(env, ids, today);
  const quizzes = await quizzesOf(env, ids, date);
  return json({ date, today, kids: kids.map((kid) => {
    const day = days.get(kid.id);
    return {
      id: kid.id, name: kid.name, grade: kid.grade, status: day.status, reportedAt: day.reportedAt,
      done: day.items.filter((i) => i.done_at).length, total: day.items.length,
      streak: streaks.get(kid.id).count, items: day.items.map((i) => parentItem(i, quizzes.get(kid.id))),
    };
  }) });
}

async function history(env, familyId, url) {
  const kid = await findKid(env, familyId, url.searchParams.get('kid'));
  const month = url.searchParams.get('month') || '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badInput('달이 올바르지 않아요');
  const { results } = await env.DB.prepare(
    `SELECT d.date, d.status, COUNT(i.id) AS total, COALESCE(SUM(CASE WHEN i.done_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS done
       FROM days d LEFT JOIN day_items i ON i.kid_id = d.kid_id AND i.date = d.date
      WHERE d.kid_id = ? AND d.date >= ? AND d.date <= ? GROUP BY d.date, d.status ORDER BY d.date`,
  ).bind(kid.id, `${month}-01`, `${month}-31`).all();
  return json({ days: results.map((r) => ({ date: r.date, total: r.total, done: r.done, status: r.status })) });
}

// 부모가 도장을 대신 찍거나 지운다. 그 뒤 오늘의 안 한 항목을 다시 계산한다(진도가 달라질 수 있어서).
async function setItem(env, familyId, now, itemId, done) {
  const found = await env.DB.prepare('SELECT kid_id FROM day_items WHERE id = ? AND family_id = ?').bind(itemId, familyId).first();
  if (!found) throw notFound();
  const today = kstDate(now);
  const args = { itemId, kidId: found.kid_id, by: 'parent', today };
  const { item } = done ? await stamp(env, args, now) : await unstamp(env, args);
  // 다 했다고 알린 날의 도장을 지웠으면 잠금도 함께 푼다(그래야 아이가 다시 찍고 알릴 수 있다).
  let reopened = false;
  if (!done) {
    const status = await env.DB.prepare('SELECT status FROM days WHERE kid_id = ? AND date = ?').bind(item.kid_id, item.date).first('status');
    if (status === 'reported') { await reopenDay(env, item.kid_id, item.date); reopened = true; }
  }
  await replanOpenItems(env, found.kid_id, today);
  return json({ item: parentItem(item), reopened });
}

async function reopen(request, env, familyId) {
  const body = await readJson(request);
  if (!isDate(body.date)) throw badInput('날짜가 올바르지 않아요');
  let kid;
  try { kid = await findKid(env, familyId, body.kid); } catch { throw badInput('아이를 골라 주세요'); }
  await reopenDay(env, kid.id, body.date);
  return json({ ok: true });
}

export async function handleParentRecords(request, env, url, now, { familyId }) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/overview') return overview(env, familyId, url, now);
  if (key === 'GET /api/parent/history') return history(env, familyId, url);
  if (key === 'POST /api/parent/days/reopen') return reopen(request, env, familyId);
  const m = /^\/api\/parent\/items\/(\d{1,12})\/(done|undo)$/.exec(url.pathname);
  if (m && request.method === 'POST') return setItem(env, familyId, now, Number(m[1]), m[2] === 'done');
  return null;
}
