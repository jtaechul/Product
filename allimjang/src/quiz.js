// 강의 뒤 퀴즈: 문제를 내어 저장하고, 고른 답을 적고, 화면에 보낼 모양을 만든다. 문제 자체는 src/quiz/ 에 있다.
import { badInput, notFound } from './rules.js';
import { EBS_COURSE_URL } from './planner.js';
import { PER_QUIZ, hasQuiz, makeQuiz } from './quiz/bank.js';

const courseOf = (item) => (item.kind === 'ebs' && typeof item.link === 'string' && item.link.startsWith(EBS_COURSE_URL) ? item.link.slice(EBS_COURSE_URL.length) : null);

// 이 항목을 끝내려면 퀴즈를 풀어야 하는가
export const needsQuiz = (item) => hasQuiz(courseOf(item), item.no_from, item.no_to);

// 항목 번호는 과제를 다시 계산할 때 바뀌므로, 과제·날짜·강좌·강의 번호로 찾는다.
const keyOf = (item) => [item.kid_id, item.date, item.task_id, courseOf(item), item.no_from];
const readRow = (env, item) => env.DB.prepare('SELECT * FROM quizzes WHERE kid_id = ? AND date = ? AND task_id = ? AND course = ? AND no_from = ?').bind(...keyOf(item)).first();

// 도장을 지울 때 함께 돌리는 문장
export const quizDrop = (env, item) => env.DB.prepare('DELETE FROM quizzes WHERE kid_id = ? AND date = ? AND task_id = ? AND course = ? AND no_from = ?')
  .bind(item.kid_id, item.date, item.task_id, courseOf(item) || '', item.no_from ?? 0);

// 여러 아이의 그날 퀴즈: Map(아이 번호 → 줄 목록)
export async function quizzesOf(env, kidIds, date) {
  if (kidIds.length === 0) return new Map();
  const found = await env.DB.batch(kidIds.map((id) => env.DB.prepare('SELECT * FROM quizzes WHERE kid_id = ? AND date = ?').bind(id, date)));
  return new Map(kidIds.map((id, i) => [id, found[i].results]));
}

const rowFor = (item, rows) => rows.find((r) => r.task_id === item.task_id && r.course === courseOf(item) && r.no_from === item.no_from);
const open = (row) => (row ? { sheet: JSON.parse(row.sheet), picks: JSON.parse(row.picks) } : { sheet: Array(PER_QUIZ).fill(null), picks: [] });
const scoreOf = ({ sheet, picks }) => picks.filter((p, i) => p === sheet[i].a).length;

// 화면에 보내는 그림. 띠그래프의 가린 수("?25")는 그 자체가 정답이라 빼고 보낸다(그림은 나머지 수로 그린다).
const figureOf = (s) => (s.f ? { f: s.f.replace(/=\?\d+/, '=?') } : {});

// 아이의 오늘 화면용: 몇 문제 가운데 몇 문제를 풀었고, 연 적이 있는지. 퀴즈가 없는 항목이면 null.
export function quizBrief(item, rows) {
  if (!needsQuiz(item)) return null;
  const row = rowFor(item, rows);
  const { sheet, picks } = open(row);
  return { total: sheet.length, solved: picks.length, opened: !!row };
}

// 부모 화면용: 맞힌 수와 틀린 문제까지.
export function quizReport(item, rows) {
  if (!needsQuiz(item)) return null;
  const quiz = open(rowFor(item, rows)); const { sheet, picks } = quiz;
  const wrong = picks.flatMap((p, i) => (p === sheet[i].a ? [] : [{ q: sheet[i].q, ...figureOf(sheet[i]), picked: sheet[i].c[p], answer: sheet[i].c[sheet[i].a] }]));
  return { total: sheet.length, solved: picks.length, score: scoreOf(quiz), wrong };
}

export async function quizFinished(env, item) {
  const row = await readRow(env, item);
  return !!row && !!row.done_at;
}

// 아이에게 보내는 모양. 정답과 풀이는 이미 푼 문제에만 붙인다.
function publicQuiz(row) {
  const quiz = open(row); const { sheet, picks } = quiz;
  return {
    total: sheet.length, solved: picks.length, score: picks.length === sheet.length ? scoreOf(quiz) : null,
    questions: sheet.map((s, i) => ({ q: s.q, ...figureOf(s), c: s.c, ...(i < picks.length ? { pick: picks[i], answer: s.a, why: s.w } : {}) })),
  };
}

// 퀴즈를 연다. 처음이면 문제를 만들어 저장한다(그 뒤에는 늘 같은 문제가 나온다).
async function openRow(env, item, now) {
  const row = await readRow(env, item);
  if (row) return row;
  const sheet = makeQuiz(courseOf(item), item.no_from, item.no_to, crypto.randomUUID());
  if (!sheet) throw notFound();
  await env.DB.prepare('INSERT OR IGNORE INTO quizzes (family_id, kid_id, date, task_id, course, no_from, sheet, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(item.family_id, ...keyOf(item), JSON.stringify(sheet), now.toISOString()).run();
  return readRow(env, item); // 두 기기가 동시에 열었으면 먼저 저장된 문제를 쓴다
}

export const openQuiz = async (env, item, now) => publicQuiz(await openRow(env, item, now));

// 답 하나를 적는다. 차례대로만 풀 수 있고, 이미 푼 문제의 답은 바뀌지 않는다.
export async function answerQuiz(env, item, { no, pick }, now) {
  const row = await openRow(env, item, now);
  const { sheet, picks } = open(row);
  const known = Number.isInteger(no) && no >= 0 && no <= picks.length && no < sheet.length;
  if (!known || !Number.isInteger(pick) || pick < 0 || pick >= sheet[no].c.length) throw badInput('답을 다시 골라 주세요');
  if (no < picks.length) return publicQuiz(row);
  const next = JSON.stringify([...picks, pick]);
  await env.DB.prepare('UPDATE quizzes SET picks = ?, done_at = ? WHERE kid_id = ? AND date = ? AND task_id = ? AND course = ? AND no_from = ? AND picks = ?')
    .bind(next, picks.length + 1 === sheet.length ? now.toISOString() : null, ...keyOf(item), row.picks).run();
  return publicQuiz(await readRow(env, item));
}
