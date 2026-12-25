// 아이 API (/api/kid/*). 모든 경로는 로그인한 아이 본인의 것만 다룬다.
import { json, fail, readJson, clientIp } from '../http.js';
import { getSettings } from '../db.js';
import {
  hashPassword, verifyPassword, openSession, whoIs, closeCurrent, clearCookie, claimAttempt, passAttempt, releaseAttempt, logAttempt, deviceLabel,
} from '../auth.js';
import {
  LIMITS, EASY_NOTES, badInput, loginRequired, tooMany, cleanLoginId, cleanText, validPassword, cleanCode, sameText,
} from '../rules.js';
import { kstDate, koreanDateLabel, isDate } from '../dates.js';
import { openDay, stamp, unstamp, reportDay, dropIfRemoved, streakOf, publicItem } from '../days.js';
import { assignDefault } from '../curriculum.js';
import { sendOnce, composeDone, composeCurriculum, parentUrlOf } from '../mailer.js';
import { uploadPhoto, servePhoto } from '../photos.js';

const LOGIN_FAILED = () => fail(401, 'LOGIN_FAILED', '아이디나 비밀번호가 맞지 않아요');
// 없는 아이디일 때도 같은 시간이 걸리도록 비교해 볼 가짜 저장값
const DUMMY_PW = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

const meOf = (kid) => ({ name: kid.name, grade: kid.grade });
const attemptOf = (request, kind, subject) => ({
  kind, subject, ip: clientIp(request), device: deviceLabel(request.headers.get('User-Agent')),
});

// 로그인한 아이의 행을 돌려준다. 아니면 401 응답을 throw 한다.
export async function requireKid(env, request, now) {
  const who = await whoIs(env, request, 'kid', now);
  if (!who) throw loginRequired();
  const kid = await env.DB.prepare('SELECT id, login_id, name, grade FROM kids WHERE id = ?').bind(who.kidId).first();
  if (!kid) throw loginRequired();
  return kid;
}

async function signup(request, env, now) {
  const body = await readJson(request);
  const loginId = cleanLoginId(body.loginId);
  const name = cleanText(body.name, LIMITS.name);
  if (!loginId) return badInput('아이디는 영어 소문자, 숫자, 밑줄로 3~20자예요');
  if (!validPassword(body.password, LIMITS.kidPwMin)) return badInput('비밀번호는 4자 이상이에요');
  if (!name) return badInput('이름은 1~20자로 적어 주세요');

  const attempt = attemptOf(request, 'signup', loginId);
  const guard = { ...attempt, subject: 'family' }; // 가족 코드 맞히기 시도는 한데 묶어 센다
  const settings = await getSettings(env);
  if (settings.signup_open !== '1') return fail(403, 'SIGNUP_CLOSED', '지금은 가입을 받지 않아요. 부모님께 말씀드려 주세요');
  const claim = await claimAttempt(env, guard, now);
  if (!claim) return tooMany();
  if (!sameText(cleanCode(body.familyCode), settings.family_code)) return fail(403, 'FAMILY_CODE', '가족 코드가 맞지 않아요');
  await releaseAttempt(env, claim); // 코드가 맞았다. 가입 성공은 아래에서 아이디로 적는다

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM kids').first('n');
  if (count >= LIMITS.maxKids) return fail(409, 'KIDS_FULL', '더 가입할 수 없어요');
  if (await env.DB.prepare('SELECT 1 AS x FROM kids WHERE login_id = ?').bind(loginId).first()) {
    return fail(409, 'ID_TAKEN', '이미 있는 아이디예요. 다른 아이디를 써 주세요');
  }
  let kidId;
  try {
    const r = await env.DB.prepare('INSERT INTO kids (login_id, name, pw, grade, created_at) VALUES (?, ?, ?, NULL, ?)')
      .bind(loginId, name, await hashPassword(body.password), now.toISOString()).run();
    kidId = r.meta.last_row_id;
  } catch {
    return fail(409, 'ID_TAKEN', '이미 있는 아이디예요. 다른 아이디를 써 주세요');
  }
  await logAttempt(env, { ...attempt, ok: true }, now);
  const cookie = await openSession(env, { role: 'kid', kidId }, now);
  return json({ name, grade: null }, 200, { 'Set-Cookie': cookie });
}

async function login(request, env, now) {
  const body = await readJson(request);
  const loginId = cleanLoginId(body.loginId);
  const subject = loginId || String(body.loginId ?? '').slice(0, 20).toLowerCase();
  const attempt = attemptOf(request, 'kid_login', subject);
  const claim = await claimAttempt(env, attempt, now);
  if (!claim) return tooMany();
  const kid = loginId
    ? await env.DB.prepare('SELECT id, name, grade, pw FROM kids WHERE login_id = ?').bind(loginId).first()
    : null;
  const ok = await verifyPassword(typeof body.password === 'string' ? body.password : '', kid ? kid.pw : DUMMY_PW);
  if (!kid || !ok) return LOGIN_FAILED(); // 잡아 둔 자리가 실패 기록으로 남는다
  await passAttempt(env, claim);
  const cookie = await openSession(env, { role: 'kid', kidId: kid.id }, now);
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
  return json({
    date, label: koreanDateLabel(date), name: kid.name, grade: kid.grade, status: day.status,
    items: day.items.map(publicItem), streak: await streakOf(env, kid.id, date),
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

async function itemUndo(request, env, now, itemId) {
  const kid = await requireKid(env, request, now);
  const date = todayFrom(await readJson(request), now);
  const { item } = await unstamp(env, { itemId, kidId: kid.id, by: 'kid', today: date });
  await dropIfRemoved(env, item); // 부모가 그 사이 지운 과제였다면 오늘 목록에서 치운다
  return json({ item: publicItem(item) });
}

// 메일은 응답을 늦추지 않도록 뒤에서 보낸다. 실패해도 아이 화면의 동작에는 영향을 주지 않는다.
function later(ctx, work) {
  const safe = work().catch((e) => console.error('allimjang mail', e && e.message));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(safe);
  return safe;
}

async function report(request, env, url, now, ctx) {
  const kid = await requireKid(env, request, now);
  const date = todayFrom(await readJson(request), now);
  const result = await reportDay(env, kid.id, date, now);
  if (result.first) {
    later(ctx, async () => {
      const day = await openDay(env, kid.id, date);
      const mail = composeDone({
        kidName: kid.name, label: koreanDateLabel(date), parentUrl: parentUrlOf(url.origin),
        items: day.items.map((i) => ({ title: i.title, note: i.note })),
      });
      await sendOnce(env, { date, kind: 'done', kidId: kid.id }, mail, now);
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
  later(ctx, () => sendOnce(env, { date: kstDate(now), kind: 'curriculum', kidId: kid.id }, composeCurriculum({
    kidName: kid.name, grade, courses: proposal.courses.map((c) => c.title), parentUrl: parentUrlOf(url.origin),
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
  const photo = /^\/api\/photo\/(\d{1,12})$/.exec(url.pathname);
  if (photo && request.method === 'GET') return servePhoto(request, env, now, Number(photo[1]));
  const up = /^\/api\/kid\/items\/(\d{1,12})\/photo$/.exec(url.pathname);
  if (up && request.method === 'POST') {
    const kid = await requireKid(env, request, now);
    const date = todayFrom({ date: url.searchParams.get('date') }, now);
    return uploadPhoto(request, env, now, kid, Number(up[1]), date);
  }
  const m = /^\/api\/kid\/items\/(\d{1,12})\/(done|undo)$/.exec(url.pathname);
  if (m && request.method === 'POST') {
    return m[2] === 'done' ? itemDone(request, env, now, Number(m[1])) : itemUndo(request, env, now, Number(m[1]));
  }
  return null;
}
