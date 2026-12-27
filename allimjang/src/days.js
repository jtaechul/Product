// 하루 기록: 그날의 과제를 찍어 두고(스냅샷), 도장·취소·알리기·다시 풀기를 처리한다.
import { fail } from './http.js';
import { planDay } from './planner.js';
import { computeStreak } from './streak.js';
import { addDays } from './dates.js';
import { notFound } from './rules.js';
import { lectureParts, lectureTeacher } from './lectures.js';
import { needsQuiz, quizBrief, quizDrop, quizFinished } from './quiz.js';

const STREAK_LOOKBACK_DAYS = 120;

const dayChanged = () => fail(409, 'DAY_CHANGED', '날짜가 바뀌었어요. 화면을 새로 불러올게요');
const dayLocked = () => fail(409, 'DAY_LOCKED', '이미 부모님께 알렸어요. 고치려면 부모님께 말씀드려 주세요');

// 그 아이의 과제 배정에 필요한 자료를 읽는 문장 네 개(과제, 쉬는 날, 진도, 그 가정의 방학 기간).
function planReads(env, kidId, date) {
  return [
    env.DB.prepare('SELECT * FROM tasks WHERE kid_id = ?').bind(kidId),
    env.DB.prepare('SELECT task_id, date FROM skips WHERE kid_id = ? AND date = ?').bind(kidId, date),
    env.DB.prepare('SELECT task_id, no_to, done_at FROM day_items WHERE kid_id = ? AND done_at IS NOT NULL AND no_to IS NOT NULL').bind(kidId),
    env.DB.prepare('SELECT vacation_start, vacation_end FROM families WHERE id = (SELECT family_id FROM kids WHERE id = ?)').bind(kidId),
  ];
}

function planOf(date, [tasks, skips, doneItems, families]) {
  const family = families.results[0] || {};
  return planDay({
    date, tasks: tasks.results, skips: skips.results, doneItems: doneItems.results,
    vacation: { start: family.vacation_start || '', end: family.vacation_end || '' },
  });
}

const planFor = async (env, kidId, date) => planOf(date, await env.DB.batch(planReads(env, kidId, date)));

const itemsRead = (env, kidId, date) => env.DB.prepare('SELECT * FROM day_items WHERE kid_id = ? AND date = ? ORDER BY sort, id').bind(kidId, date);

// 한 과제는 하루에 한 항목만 생긴다(겹쳐 불러도 OR IGNORE로 한 번만 들어간다). 가정 번호는 아이의 줄에서 가져온다.
function insertItems(env, kidId, date, planned) {
  return planned.map((p) => env.DB.prepare(
    `INSERT OR IGNORE INTO day_items (family_id, kid_id, date, task_id, kind, title, subject, proof, no_from, no_to, link, sort)
     SELECT family_id, id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM kids WHERE id = ?`,
  ).bind(date, p.task_id, p.kind, p.title, p.subject, p.proof, p.no_from, p.no_to, p.link, p.sort, kidId));
}

// 여러 아이의 그날 기록을 한꺼번에 연다. 처음이면 과제를 배정해 찍어 둔다.
// 아이가 몇 명이든 데이터베이스 요청은 세 번까지다(정시 작업이 여러 가정을 한 번에 처리한다).
export async function openDays(env, kidIds, date) {
  const out = new Map();
  if (kidIds.length === 0) return out;
  const found = await env.DB.batch(kidIds.flatMap((id) => [
    env.DB.prepare('SELECT status, reported_at FROM days WHERE kid_id = ? AND date = ?').bind(id, date), itemsRead(env, id, date),
  ]));
  const fresh = [];
  kidIds.forEach((id, i) => {
    const day = found[i * 2].results[0];
    if (day) out.set(id, { status: day.status, reportedAt: day.reported_at, items: found[i * 2 + 1].results });
    else fresh.push(id);
  });
  if (fresh.length === 0) return out;

  const reads = await env.DB.batch(fresh.flatMap((id) => planReads(env, id, date)));
  const last = []; // 아이마다 마지막 문장(항목 다시 읽기)의 자리
  const stmts = [];
  fresh.forEach((id, i) => {
    stmts.push(
      env.DB.prepare("INSERT OR IGNORE INTO days (family_id, kid_id, date, status) SELECT family_id, id, ?, 'open' FROM kids WHERE id = ?").bind(date, id),
      ...insertItems(env, id, date, planOf(date, reads.slice(i * 4, i * 4 + 4))),
    );
    last.push(stmts.push(itemsRead(env, id, date)) - 1);
  });
  const done = await env.DB.batch(stmts);
  fresh.forEach((id, i) => out.set(id, { status: 'open', reportedAt: null, items: done[last[i]].results }));
  return out;
}

export async function openDay(env, kidId, date) {
  return (await openDays(env, [kidId], date)).get(kidId);
}

// 과제나 지난 기록이 바뀌었을 때: 아직 안 한 항목만 새로 계산한다. 알린 날과 아직 열지 않은 날은 그대로 둔다.
export async function replanOpenItems(env, kidId, date) {
  if ((await statusOf(env, kidId, date)) !== 'open') return;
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
    // 퀴즈가 있는 강의는 퀴즈가 인증을 대신한다. 소감은 쓰고 싶을 때만 쓴다.
    if (needsQuiz(item)) {
      if (!(await quizFinished(env, item))) throw fail(409, 'QUIZ_REQUIRED', '강의 퀴즈를 먼저 풀어 주세요. 퀴즈가 안 보이면 앱을 완전히 닫았다가 다시 열어 주세요');
    } else if (item.proof === 'note' && !note) throw fail(400, 'PROOF_REQUIRED', '한 줄 소감을 적어 주세요');
    if (item.proof === 'photo' && !photoKey) throw fail(400, 'PROOF_REQUIRED', '사진을 올려 주세요');
  }
  const r = await env.DB.prepare(
    'UPDATE day_items SET done_at = ?, done_by = ?, note = ?, photo_key = ?, photo_until = ?, watch_sec = ? WHERE id = ? AND kid_id = ? AND done_at IS NULL',
  ).bind(now.toISOString(), by, item.proof === 'note' ? note : null, photoKey, photoUntil,
    by === 'kid' && item.kind === 'ebs' ? watchSec : null, itemId, kidId).run();
  return { item: await findItem(env, itemId, kidId), already: r.meta.changes !== 1 };
}

// 도장을 지운다. 올린 사진도 함께 지운다. 부모가 지우면 퀴즈도 지워 아이가 새 문제로 다시 푼다.
export async function unstamp(env, { itemId, kidId, by, today }) {
  const item = await findItem(env, itemId, kidId);
  await guardKid(env, item, by, today);
  if (!item.done_at) return { item };
  await env.DB.batch([
    env.DB.prepare('UPDATE day_items SET done_at = NULL, done_by = NULL, note = NULL, photo_key = NULL, photo_until = NULL, watch_sec = NULL WHERE id = ? AND kid_id = ?').bind(itemId, kidId),
    ...(by === 'parent' ? [quizDrop(env, item)] : []),
  ]);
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

// 여러 아이의 연속 도장을 한 번의 요청으로 센다.
export async function streaksOf(env, kidIds, today) {
  if (kidIds.length === 0) return new Map();
  const found = await env.DB.batch(kidIds.map((id) => env.DB.prepare(
    `SELECT date, COUNT(*) AS total, SUM(CASE WHEN done_at IS NOT NULL THEN 1 ELSE 0 END) AS done
       FROM day_items WHERE kid_id = ? AND date >= ? AND date <= ? GROUP BY date ORDER BY date`,
  ).bind(id, addDays(today, -STREAK_LOOKBACK_DAYS), today)));
  return new Map(kidIds.map((id, i) => [id, computeStreak(found[i].results, today)]));
}

export async function streakOf(env, kidId, today) {
  return (await streaksOf(env, [kidId], today)).get(kidId);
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

// 화면에 내보낼 항목 모양(사진 키 같은 내부 값은 내보내지 않는다). quizzes 는 그 아이의 그날 퀴즈 줄들이다.
export function publicItem(item, quizzes = []) {
  return {
    id: item.id, title: item.title, subject: item.subject, kind: item.kind, proof: item.proof, link: item.link,
    done: !!item.done_at, doneAt: item.done_at, note: item.note, hasPhoto: !!item.photo_key,
    watchSec: item.watch_sec ?? null, lecture: lectureOf(item), quiz: quizBrief(item, quizzes),
  };
}
