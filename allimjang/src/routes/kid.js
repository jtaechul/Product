// 아이 API (/api/kid/*). 모든 경로는 로그인한 아이 본인의 것만 다룬다.
import { json, fail, readJson, later } from '../http.js';
import { hashPassword, verifyPassword, openSession, closeCurrent, clearCookie, claimAttempt, passAttempt, releaseAttempt, logAttempt } from '../auth.js';
import { LIMITS, EASY_NOTES, ID_RULE, badInput, idTaken, tooMany, cleanLoginId, cleanText, validPassword, cleanCode } from '../rules.js';
import { DUMMY_PW, attemptOf, familyClosed, requireKid } from '../access.js';
import { kstDate, koreanDateLabel, isDate } from '../dates.js';
import { openDay, checkItem, stamp, unstamp, reportDay, dropIfRemoved, streakOf, publicItem } from '../days.js';
import { assignDefault } from '../curriculum.js';
import { sendOnce, composeDone, composeCurriculum, parentUrlOf } from '../mailer.js';
import { uploadPhoto, servePhoto } from '../photos.js';
import { countDoor } from '../door.js';
import { answerQuiz, openQuiz, quizzesOf } from '../quiz.js';

const LOGIN_FAILED = () => fail(401, 'LOGIN_FAILED', '아이디나 비밀번호가 맞지 않아요');
const meOf = (kid) => ({ name: kid.name, grade: kid.grade });

// 가입: 가족 코드가 어느 가정인지 정한다. 아이 아이디는 앱 전체에서 겹칠 수 없다.
async function signup(request, env, now) {
  const body = await readJson(request);
  const loginId = cleanLoginId(body.loginId);
  const name = cleanText(body.name, LIMITS.name);
  if (!loginId) return badInput(ID_RULE);
  if (!validPassword(body.password, LIMITS.kidPwMin)) return badInput('비밀번호는 4자 이상이에요');
  if (!name) return badInput('이름은 1~20자로 적어 주세요');

  // 가족 코드 맞히기 시도는 한데 묶어 세되 접속지별로도 센다(한 사람의 장난으로 모든 가정의 가입이 막히지 않게).
  const attempt = attemptOf(request, 'signup', loginId);
  const claim = await claimAttempt(env, { ...attempt, subject: 'family', perNetwork: true }, now);
  if (!claim) return tooMany();
  const code = cleanCode(body.familyCode);
  const family = code ? await env.DB.prepare('SELECT id, status, signup_open FROM families WHERE family_code = ?').bind(code).first() : null;
  if (!family) return fail(403, 'FAMILY_CODE', '가족 코드가 맞지 않아요'); // 잡아 둔 자리가 실패 기록으로 남는다
  await releaseAttempt(env, claim); // 코드가 맞았다. 가입 성공은 아래에서 아이디로 적는다
  if (family.status !== 'active') return familyClosed();
  if (family.signup_open !== 1) return fail(403, 'SIGNUP_CLOSED', '지금은 가입을 받지 않아요. 부모님께 말씀드려 주세요');

  if (await env.DB.prepare('SELECT 1 AS x FROM kids WHERE login_id = ?').bind(loginId).first()) return idTaken();
  let r;
  try {
    r = await env.DB.prepare(
      'INSERT INTO kids (family_id, login_id, name, pw, grade, created_at) SELECT ?, ?, ?, ?, NULL, ? WHERE (SELECT COUNT(*) FROM kids WHERE family_id = ?) < ?',
    ).bind(family.id, loginId, name, await hashPassword(body.password), now.toISOString(), family.id, LIMITS.maxKids).run();
  } catch (e) { if (/unique/i.test(String(e && e.message))) return idTaken(); throw e; }
  if (r.meta.changes !== 1) return fail(409, 'KIDS_FULL', '더 가입할 수 없어요');
  await logAttempt(env, { ...attempt, ok: true, familyId: family.id }, now);
  const cookie = await openSession(env, { role: 'kid', familyId: family.id, kidId: r.meta.last_row_id }, now);
  return json({ name, grade: null }, 200, { 'Set-Cookie': cookie });
}

async function login(request, env, now) {
  const body = await readJson(request);
  const loginId = cleanLoginId(body.loginId);
  const subject = loginId || String(body.loginId ?? '').slice(0, 20).toLowerCase();
  const kid = loginId
    ? await env.DB.prepare('SELECT k.id, k.family_id, k.name, k.grade, k.pw, f.status FROM kids k JOIN families f ON f.id = k.family_id WHERE k.login_id = ?').bind(loginId).first()
    : null;
  const claim = await claimAttempt(env, attemptOf(request, 'kid_login', subject, { familyId: kid ? kid.family_id : null }), now);
  if (!claim) return tooMany();
  const ok = await verifyPassword(typeof body.password === 'string' ? body.password : '', kid ? kid.pw : DUMMY_PW);
  if (!kid || !ok) return LOGIN_FAILED(); // 잡아 둔 자리가 실패 기록으로 남는다
  await passAttempt(env, claim);
  if (kid.status !== 'active') return familyClosed();
  const cookie = await openSession(env, { role: 'kid', familyId: kid.family_id, kidId: kid.id }, now);
  return json(meOf(kid), 200, { 'Set-Cookie': cookie });
}

async function logout(request, env) {
  await closeCurrent(env, request, 'kid');
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie('kid') });
}

// 화면이 알고 있는 날짜가 서버의 오늘과 같은지 확인하고 오늘 날짜를 돌려준다.
function todayFrom(body, now) {
  if (!isDate(body.date)) throw badInput('날짜가 올바르지 않아요');
  const today = kstDate(now);
  if (body.date !== today) throw fail(409, 'DAY_CHANGED', '날짜가 바뀌었어요. 화면을 새로 불러올게요');
  return today;
}

async function today(request, env, now) {
  const kid = await requireKid(env, request, now);
  const date = kstDate(now);
  const day = await openDay(env, kid.id, date);
  const quizzes = (await quizzesOf(env, [kid.id], date)).get(kid.id);
  return json({
    date, label: koreanDateLabel(date), name: kid.name, grade: kid.grade, status: day.status,
    items: day.items.map((i) => publicItem(i, quizzes)), streak: await streakOf(env, kid.id, date),
  });
}

// 소감: 1~2학년은 세 문장 중 하나, 그 밖에는 200자까지. 비어 있으면 null.
function noteFrom(body, grade) {
  if (body.note == null || (typeof body.note === 'string' && !body.note.trim())) return null;
  const text = cleanText(body.note, LIMITS.note);
  if (!text) throw badInput('소감은 200자까지 적을 수 있어요');
  if (grade != null && grade <= 2 && !EASY_NOTES.includes(text)) throw badInput('세 가지 중에서 골라 주세요');
  return text;
}

// EBS 강의를 보고 온 시간(초). 아이 기기가 잰 값이라 참고용이다. 0초~6시간의 정수만 받고, 그 밖의 값은 남기지 않는다.
const WATCH_MAX_SEC = 6 * 3600;
function watchSecFrom(body) {
  const v = body.awaySec;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  return Math.min(Math.floor(v), WATCH_MAX_SEC);
}

async function itemDone(request, env, now, itemId) {
  const kid = await requireKid(env, request, now);
  const body = await readJson(request);
  const date = todayFrom(body, now);
  const { item } = await stamp(env, { itemId, kidId: kid.id, by: 'kid', note: noteFrom(body, kid.grade), watchSec: watchSecFrom(body), today: date }, now);
  return json({ item: publicItem(item) });
}

// 강의 뒤 퀴즈. { date } 만 오면 퀴즈를 열고, { date, no, pick } 이 오면 답을 적는다.
async function itemQuiz(request, env, now, itemId) {
  const kid = await requireKid(env, request, now);
  const body = await readJson(request);
  const item = await checkItem(env, { itemId, kidId: kid.id, by: 'kid', today: todayFrom(body, now) });
  const opening = body.no === undefined && body.pick === undefined;
  return json(opening ? await openQuiz(env, item, now) : await answerQuiz(env, item, body, now));
}

async function itemUndo(request, env, now, itemId) {
  const kid = await requireKid(env, request, now);
  const date = todayFrom(await readJson(request), now);
  const { item } = await unstamp(env, { itemId, kidId: kid.id, by: 'kid', today: date });
  await dropIfRemoved(env, item); // 부모가 그 사이 지운 과제였다면 오늘 목록에서 치운다
  return json({ item: publicItem(item) });
}

async function report(request, env, url, now, ctx) {
  const kid = await requireKid(env, request, now);
  const date = todayFrom(await readJson(request), now);
  const result = await reportDay(env, kid.id, date, now);
  if (result.first) {
    later(ctx, async () => {
      const day = await openDay(env, kid.id, date);
      const { count: streak } = await streakOf(env, kid.id, date);
      const mail = composeDone({ kidName: kid.name, label: koreanDateLabel(date), total: day.items.length, streak, parentUrl: parentUrlOf(url.origin) });
      await sendOnce(env, { date, kind: 'done', familyId: kid.family_id, kidId: kid.id }, mail, now);
    });
  }
  return json({ reported: result.reported });
}

// 가입 뒤 한 번만 학년을 넣는다. 나중에 바꾸는 것은 부모 화면에서 한다.
async function setGrade(request, env, url, now, ctx) {
  const kid = await requireKid(env, request, now);
  const { grade } = await readJson(request);
  if (!Number.isInteger(grade) || grade < 1 || grade > 6) return badInput('학년은 1~6 중에서 골라 주세요');
  const r = await env.DB.prepare('UPDATE kids SET grade = ? WHERE id = ? AND grade IS NULL').bind(grade, kid.id).run();
  if (r.meta.changes !== 1) return fail(409, 'GRADE_SET', '학년은 이미 정했어요. 바꾸려면 부모님께 말씀드려 주세요');
  const proposal = await assignDefault(env, kid.id, grade, now);
  later(ctx, () => sendOnce(env, { date: kstDate(now), kind: 'curriculum', familyId: kid.family_id, kidId: kid.id }, composeCurriculum({
    kidName: kid.name, grade, term: proposal.term, courses: proposal.courses.map((c) => c.title), parentUrl: parentUrlOf(url.origin),
  }), now));
  return json({ name: kid.name, grade });
}

// 맡지 않는 경로는 null을 돌려준다.
export async function handleKid(request, env, url, now, ctx) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'POST /api/kid/signup') return signup(request, env, now);
  if (key === 'POST /api/kid/login') return login(request, env, now);
  if (key === 'POST /api/kid/logout') return logout(request, env);
  if (key === 'GET /api/kid/me') return json(meOf(await requireKid(env, request, now)));
  if (key === 'POST /api/kid/grade') return setGrade(request, env, url, now, ctx);
  if (key === 'GET /api/kid/today') return today(request, env, now);
  if (key === 'POST /api/kid/report') return report(request, env, url, now, ctx);
  if (key === 'POST /api/kid/door') { await requireKid(env, request, now); return countDoor(request, env, now); }
  const photo = /^\/api\/photo\/(\d{1,12})$/.exec(url.pathname);
  if (photo && request.method === 'GET') return servePhoto(request, env, now, Number(photo[1]));
  const up = /^\/api\/kid\/items\/(\d{1,12})\/photo$/.exec(url.pathname);
  if (up && request.method === 'POST') {
    const kid = await requireKid(env, request, now);
    const date = todayFrom({ date: url.searchParams.get('date') }, now);
    return uploadPhoto(request, env, now, kid, Number(up[1]), date);
  }
  const m = /^\/api\/kid\/items\/(\d{1,12})\/(done|undo|quiz)$/.exec(url.pathname);
  if (m && request.method === 'POST') {
    return { done: itemDone, undo: itemUndo, quiz: itemQuiz }[m[2]](request, env, now, Number(m[1]));
  }
  return null;
}
