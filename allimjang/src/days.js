// 하루 기록: 그날의 과제를 찍어 두고(스냅샷), 도장·취소·알리기·다시 풀기를 처리한다.
import { fail } from './http.js';
import { getSettings } from './db.js';
import { planDay } from './planner.js';
import { computeStreak } from './streak.js';
import { addDays } from './dates.js';
import { notFound } from './rules.js';
import { lectureParts, lectureTeacher } from './lectures.js';

const STREAK_LOOKBACK_DAYS = 120;

const dayChanged = () => fail(409, 'DAY_CHANGED', '날짜가 바뀌었어요. 화면을 새로 불러올게요');
const dayLocked = () => fail(409, 'DAY_LOCKED', '이미 부모님께 알렸어요. 고치려면 부모님께 말씀드려 주세요');

async function itemsOf(env, kidId, date) {
  const { results } = await env.DB.prepare('SELECT * FROM day_items WHERE kid_id = ? AND date = ? ORDER BY sort, id')
    .bind(kidId, date).all();
  return results;
}

// 그 아이의 과제 배정에 필요한 자료를 한 번에 읽는다.
async function planFor(env, kidId, date) {
  const [tasks, skips, doneItems, settings] = await Promise.all([
    env.DB.prepare('SELECT * FROM tasks WHERE kid_id = ?').bind(kidId).all(),
    env.DB.prepare('SELECT task_id, date FROM skips WHERE kid_id = ? AND date = ?').bind(kidId, date).all(),
    env.DB.prepare('SELECT task_id, no_to, done_at FROM day_items WHERE kid_id = ? AND done_at IS NOT NULL AND no_to IS NOT NULL')
      .bind(kidId).all(),
    getSettings(env),
  ]);
  return planDay({
    date,
    tasks: tasks.results,
    skips: skips.results,
    doneItems: doneItems.results,
    vacation: { start: settings.vacation_start || '', end: settings.vacation_end || '' },
  });
}

// 한 과제는 하루에 한 항목만 생긴다(겹쳐 불러도 OR IGNORE로 한 번만 들어간다).
function insertItems(env, kidId, date, planned) {
  return planned.map((p) => env.DB.prepare(
    `INSERT OR IGNORE INTO day_items (kid_id, date, task_id, kind, title, subject, proof, no_from, no_to, link, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(kidId, date, p.task_id, p.kind, p.title, p.subject, p.proof, p.no_from, p.no_to, p.link, p.sort));
}

// 그날의 기록을 연다. 처음이면 과제를 배정해 찍어 둔다.
export async function openDay(env, kidId, date) {
  let day = await env.DB.prepare('SELECT status, reported_at FROM days WHERE kid_id = ? AND date = ?').bind(kidId, date).first();
  if (!day) {
    const planned = await planFor(env, kidId, date);
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO days (kid_id, date, status) VALUES (?, ?, 'open')").bind(kidId, date),
      ...insertItems(env, kidId, date, planned),
    ]);
    day = { status: 'open', reported_at: null };
  }
  return { status: day.status, reportedAt: day.reported_at, items: await itemsOf(env, kidId, date) };
}

// 과제나 지난 기록이 바뀌었을 때: 아직 안 한 항목만 새로 계산한다. 알린 날과 아직 열지 않은 날은 그대로 둔다.
export async function replanOpenItems(env, kidId, date) {
  const day = await env.DB.prepare('SELECT status FROM days WHERE kid_id = ? AND date = ?').bind(kidId, date).first();
  if (!day || day.status !== 'open') return;
  const planned = await planFor(env, kidId, date);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM day_items WHERE kid_id = ? AND date = ? AND done_at IS NULL').bind(kidId, date),
    ...insertItems(env, kidId, date, planned),
  ]);
}

async function findItem(env, itemId, kidId) {
  const item = await env.DB.prepare('SELECT * FROM day_items WHERE id = ? AND kid_id = ?').bind(itemId, kidId).first();
  if (!item) throw notFound(); // 다른 아이의 항목도 "없음"으로 답한다
  return item;
}

async function statusOf(env, kidId, date) {
  return env.DB.prepare('SELECT status FROM days WHERE kid_id = ? AND date = ?').bind(kidId, date).first('status');
}

// 아이는 오늘의, 아직 알리지 않은 항목만 바꿀 수 있다. 부모는 어느 날이든 바꿀 수 있다.
async function guardKid(env, item, by, today) {
  if (by !== 'kid') return;
  if (item.date !== today) throw dayChanged();
  if ((await statusOf(env, item.kid_id, item.date)) === 'reported') throw dayLocked();
}

// 아이(또는 부모)가 그 항목을 지금 바꿀 수 있는지 확인하고 항목을 돌려준다. 안 되면 오류 응답을 throw 한다.
export async function checkItem(env, { itemId, kidId, by, today }) {
  const item = await findItem(env, itemId, kidId);
  await guardKid(env, item, by, today);
  return item;
}

// 도장을 찍는다. 이미 찍힌 항목이면 아무것도 바꾸지 않고 { already: true } 를 돌려준다.
export async function stamp(env, { itemId, kidId, by, note = null, photoKey = null, photoUntil = null, watchSec = null, today }, now) {
  const item = await findItem(env, itemId, kidId);
  await guardKid(env, item, by, today);
  if (item.done_at) return { item, already: true };
  if (by === 'kid') {
    if (item.proof === 'note' && !note) throw fail(400, 'PROOF_REQUIRED', '한 줄 소감을 적어 주세요');
    if (item.proof === 'photo' && !photoKey) throw fail(400, 'PROOF_REQUIRED', '사진을 올려 주세요');
  }
  const r = await env.DB.prepare(
    'UPDATE day_items SET done_at = ?, done_by = ?, note = ?, photo_key = ?, photo_until = ?, watch_sec = ? WHERE id = ? AND kid_id = ? AND done_at IS NULL',
  ).bind(now.toISOString(), by, item.proof === 'note' ? note : null, photoKey, photoUntil,
    by === 'kid' && item.kind === 'ebs' ? watchSec : null, itemId, kidId).run();
  return { item: await findItem(env, itemId, kidId), already: r.meta.changes !== 1 };
}

// 도장을 지운다. 올린 사진도 함께 지운다.
export async function unstamp(env, { itemId, kidId, by, today }) {
  const item = await findItem(env, itemId, kidId);
  await guardKid(env, item, by, today);
  if (!item.done_at) return { item };
  await env.DB.prepare('UPDATE day_items SET done_at = NULL, done_by = NULL, note = NULL, photo_key = NULL, photo_until = NULL, watch_sec = NULL WHERE id = ? AND kid_id = ?')
    .bind(itemId, kidId).run();
  if (item.photo_key) await env.PHOTOS.delete(item.photo_key);
  return { item: await findItem(env, itemId, kidId) };
}

// 도장을 지운 항목이 부모가 그 사이 지운 과제(그날 계획에 없는 과제)의 것이면 목록에서 치운다.
// 다른 항목은 건드리지 않는다(화면이 들고 있는 항목 번호가 바뀌지 않게).
export async function dropIfRemoved(env, item) {
  const planned = await planFor(env, item.kid_id, item.date);
  if (planned.some((p) => p.task_id === item.task_id)) return;
  await env.DB.prepare('DELETE FROM day_items WHERE id = ? AND kid_id = ? AND done_at IS NULL').bind(item.id, item.kid_id).run();
}

// "다 했어요": 모든 과제가 끝났을 때만 그날을 잠근다. first는 이번 호출이 처음 알린 것인지.
export async function reportDay(env, kidId, today, now) {
  const day = await openDay(env, kidId, today);
  if (day.status === 'reported') return { reported: true, first: false };
  if (day.items.length === 0) throw fail(409, 'NO_TASKS', '오늘은 과제가 없는 날이에요');
  if (day.items.some((i) => !i.done_at)) throw fail(409, 'NOT_ALL_DONE', '아직 남은 과제가 있어요');
  const r = await env.DB.prepare("UPDATE days SET status = 'reported', reported_at = ? WHERE kid_id = ? AND date = ? AND status = 'open'")
    .bind(now.toISOString(), kidId, today).run();
  return { reported: true, first: r.meta.changes === 1 };
}

// 부모가 잠긴 날을 다시 푼다.
export async function reopenDay(env, kidId, date) {
  await env.DB.prepare("UPDATE days SET status = 'open', reported_at = NULL WHERE kid_id = ? AND date = ?").bind(kidId, date).run();
}

// 날짜별 과제 수와 끝낸 수(연속 도장·달력에 쓴다).
export async function dayStats(env, kidId, fromDate, toDate) {
  const { results } = await env.DB.prepare(
    `SELECT date, COUNT(*) AS total, SUM(CASE WHEN done_at IS NOT NULL THEN 1 ELSE 0 END) AS done
       FROM day_items WHERE kid_id = ? AND date >= ? AND date <= ? GROUP BY date ORDER BY date`,
  ).bind(kidId, fromDate, toDate).all();
  return results;
}

export async function streakOf(env, kidId, today) {
  return computeStreak(await dayStats(env, kidId, addDays(today, -STREAK_LOOKBACK_DAYS), today), today);
}

// EBS 항목의 수업 카드에 쓸 정보: 강좌 이름, 몇 강인지, 선생님, EBS에 적힌 강의 이름.
function lectureOf(item) {
  if (item.kind !== 'ebs') return null;
  const m = /^(.*?)\s*(\d+(?:~\d+)?\D{1,4})$/.exec(item.title);
  return {
    course: m ? m[1] : item.title, no: m ? m[2] : '',
    teacher: lectureTeacher(item.link), parts: lectureParts(item.link, item.no_from, item.no_to).map((p) => ({ find: p.find, name: p.name })),
  };
}

// 화면에 내보낼 항목 모양(사진 키 같은 내부 값은 내보내지 않는다).
export function publicItem(item) {
  return {
    id: item.id, title: item.title, subject: item.subject, kind: item.kind, proof: item.proof, link: item.link,
    done: !!item.done_at, doneAt: item.done_at, note: item.note, hasPhoto: !!item.photo_key,
    watchSec: item.watch_sec ?? null, lecture: lectureOf(item),
  };
}
