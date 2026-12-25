// 부모 API: 설정, 가족 코드, 부모 비밀번호, 아이 계정 관리, 접속 기록.
import { json, fail, readJson, clientIp } from '../http.js';
import { getSettings, setSetting, randomCode } from '../db.js';
import {
  hashPassword, verifyPassword, openSession, closeSessions, claimAttempt, releaseAttempt, deviceLabel,
} from '../auth.js';
import { LIMITS, badInput, tooMany, cleanText, validPassword } from '../rules.js';
import { kstDate, isDate } from '../dates.js';
import { replanOpenItems } from '../days.js';
import { findKid } from './parent-tasks.js';
import { assignDefault } from '../curriculum.js';
import { sendOnce, composeTest, parentUrlOf } from '../mailer.js';

const RELAY_PREFIX = 'https://script.google.com/';
const MAX_MAIL_TO = 4;
const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;
const isBool = (v) => v === true || v === false;
const isHour = (v) => Number.isInteger(v) && v >= 0 && v <= 23;

function mailToOf(settings) {
  try { const list = JSON.parse(settings.mail_to || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

async function replanAll(env, now) {
  const { results } = await env.DB.prepare('SELECT id FROM kids').all();
  for (const kid of results) await replanOpenItems(env, kid.id, kstDate(now));
}

// 비밀번호 해시와 발송 창구 열쇠는 어떤 응답에도 넣지 않는다(열쇠는 넣었는지 여부만).
async function read(env) {
  const s = await getSettings(env);
  const { results: kids } = await env.DB.prepare('SELECT id, login_id, name, grade FROM kids ORDER BY id').all();
  return json({
    vacationStart: s.vacation_start || '', vacationEnd: s.vacation_end || '',
    mailTo: mailToOf(s), relayUrl: s.relay_url || '', relayKeySet: !!s.relay_key,
    mailDone: s.mail_done === '1', mailEvening: s.mail_evening === '1', mailNotstarted: s.mail_notstarted === '1',
    eveningHour: Number(s.evening_hour), notstartedHour: Number(s.notstarted_hour),
    familyCode: s.family_code, signupOpen: s.signup_open === '1',
    kids: kids.map((k) => ({ id: k.id, loginId: k.login_id, name: k.name, grade: k.grade })),
  });
}

// 보낸 항목만 고친다. 하나라도 틀리면 아무것도 바꾸지 않는다.
async function write(request, env, now) {
  const body = await readJson(request);
  const current = await getSettings(env);
  const next = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  for (const [key, column] of [['vacationStart', 'vacation_start'], ['vacationEnd', 'vacation_end']]) {
    if (!has(key)) continue;
    if (body[key] !== '' && !isDate(body[key])) throw badInput('방학 날짜가 올바르지 않아요');
    next[column] = body[key];
  }
  const start = has('vacationStart') ? body.vacationStart : current.vacation_start || '';
  const end = has('vacationEnd') ? body.vacationEnd : current.vacation_end || '';
  if (start && end && start > end) throw badInput('방학이 끝나는 날은 시작하는 날보다 뒤여야 해요');

  if (has('mailTo')) {
    const list = body.mailTo;
    if (!Array.isArray(list) || list.length > MAX_MAIL_TO) throw badInput('메일 주소는 4개까지 넣을 수 있어요');
    const cleaned = list.map((v) => (typeof v === 'string' ? v.trim() : ''));
    if (!cleaned.every((v) => v.length <= 100 && EMAIL.test(v))) throw badInput('메일 주소가 올바르지 않아요');
    next.mail_to = JSON.stringify([...new Set(cleaned)]);
  }
  if (has('relayUrl')) {
    const url = typeof body.relayUrl === 'string' ? body.relayUrl.trim() : null;
    if (url === null || url.length > 300 || (url !== '' && !url.startsWith(RELAY_PREFIX))) {
      throw badInput('발송 창구 주소는 https://script.google.com/ 으로 시작해야 해요');
    }
    next.relay_url = url;
  }
  if (has('relayKey')) {
    const key = typeof body.relayKey === 'string' ? body.relayKey.trim() : '';
    if (key.length < 20 || key.length > 200) throw badInput('열쇠는 20자 이상이어야 해요');
    next.relay_key = key;
  }
  for (const [key, column] of [['mailDone', 'mail_done'], ['mailEvening', 'mail_evening'], ['mailNotstarted', 'mail_notstarted'], ['signupOpen', 'signup_open']]) {
    if (!has(key)) continue;
    if (!isBool(body[key])) throw badInput('켜기·끄기 값이 올바르지 않아요');
    next[column] = body[key] ? '1' : '0';
  }
  for (const [key, column] of [['eveningHour', 'evening_hour'], ['notstartedHour', 'notstarted_hour']]) {
    if (!has(key)) continue;
    if (!isHour(body[key])) throw badInput('시각은 0~23 사이의 숫자예요');
    next[column] = String(body[key]);
  }

  for (const [column, value] of Object.entries(next)) await setSetting(env, column, value);
  if ('vacation_start' in next || 'vacation_end' in next) await replanAll(env, now);
  return read(env);
}

async function rotateFamilyCode(env) {
  const familyCode = randomCode(6);
  await setSetting(env, 'family_code', familyCode);
  return json({ familyCode });
}

// 부모 비밀번호 바꾸기: 다른 기기의 부모 로그인은 모두 풀리고, 바꾼 기기는 새 로그인으로 이어진다.
async function changePassword(request, env, now) {
  const body = await readJson(request);
  const attempt = { kind: 'parent_login', subject: 'parent', ip: clientIp(request), device: deviceLabel(request.headers.get('User-Agent')), perNetwork: true };
  const claim = await claimAttempt(env, attempt, now);
  if (!claim) return tooMany();
  const settings = await getSettings(env);
  if (!(await verifyPassword(typeof body.current === 'string' ? body.current : '', settings.parent_pw || ''))) {
    return fail(401, 'LOGIN_FAILED', '현재 비밀번호가 맞지 않아요'); // 잡아 둔 자리가 실패 기록으로 남는다
  }
  await releaseAttempt(env, claim);
  if (!validPassword(body.next, LIMITS.parentPwMin)) throw badInput('새 비밀번호는 8자 이상이에요');
  await setSetting(env, 'parent_pw', await hashPassword(body.next));
  await closeSessions(env, { role: 'parent' });
  const cookie = await openSession(env, { role: 'parent' }, now);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function updateKid(request, env, now, id) {
  const kid = await findKid(env, id);
  const body = await readJson(request);
  const hasName = body.name !== undefined; const hasGrade = body.grade !== undefined;
  if (!hasName && !hasGrade) throw badInput('바꿀 내용이 없어요');
  let name = kid.name; let grade = kid.grade;
  if (hasName) { name = cleanText(body.name, LIMITS.name); if (!name) throw badInput('이름은 1~20자로 적어 주세요'); }
  if (hasGrade) {
    if (!Number.isInteger(body.grade) || body.grade < 1 || body.grade > 6) throw badInput('학년은 1~6 중에서 골라 주세요');
    grade = body.grade;
  }
  const gradeChanged = grade !== kid.grade;
  const stmts = [env.DB.prepare('UPDATE kids SET name = ?, grade = ? WHERE id = ?').bind(name, grade, kid.id)];
  // 학년이 바뀌면 이전 학년의 EBS 과제는 멈춘다. 새 커리큘럼은 부모가 확인하고 적용한다.
  if (gradeChanged) stmts.push(env.DB.prepare("UPDATE tasks SET active = 0 WHERE kid_id = ? AND kind = 'ebs'").bind(kid.id));
  await env.DB.batch(stmts);
  // 학년이 처음 정해진 것이면(아이보다 부모가 먼저 넣은 경우) 아이가 고른 것과 똑같이 강의를 바로 배정한다.
  let ebsAssigned = 0;
  if (gradeChanged && kid.grade == null) ebsAssigned = (await assignDefault(env, kid.id, grade, now)).courses.length;
  else if (gradeChanged) await replanOpenItems(env, kid.id, kstDate(now));
  return json({ id: kid.id, loginId: kid.login_id, name, grade, gradeChanged, ebsAssigned });
}

async function resetKidPassword(request, env, id) {
  const kid = await findKid(env, id);
  const body = await readJson(request);
  if (!validPassword(body.password, LIMITS.kidPwMin)) throw badInput('비밀번호는 4자 이상이에요');
  await env.DB.prepare('UPDATE kids SET pw = ? WHERE id = ?').bind(await hashPassword(body.password), kid.id).run();
  await closeSessions(env, { role: 'kid', kidId: kid.id });
  return json({ ok: true });
}

// 아이 계정과 그 아이의 기록·사진·로그인을 모두 지운다.
async function deleteKid(env, id) {
  const kid = await findKid(env, id);
  const { results } = await env.DB.prepare('SELECT photo_key FROM day_items WHERE kid_id = ? AND photo_key IS NOT NULL').bind(kid.id).all();
  for (const row of results) await env.PHOTOS.delete(row.photo_key);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM day_items WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM days WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM tasks WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM skips WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM sessions WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM mail_log WHERE kid_id = ?').bind(kid.id),
    // 접속 기록에 남은 이 아이의 아이디(로그인 시도, 가입 성공)도 지운다.
    env.DB.prepare("DELETE FROM auth_events WHERE subject = ? AND (kind = 'kid_login' OR (kind = 'signup' AND ok = 1))").bind(kid.login_id),
    env.DB.prepare('DELETE FROM kids WHERE id = ?').bind(kid.id),
  ]);
  return json({ ok: true });
}

async function authEvents(env) {
  const { results } = await env.DB.prepare('SELECT at, kind, subject, ip_prefix, device, ok FROM auth_events ORDER BY id DESC LIMIT 50').all();
  return json({ events: results.map((e) => ({ at: e.at, kind: e.kind, subject: e.subject, ipPrefix: e.ip_prefix, device: e.device, ok: e.ok === 1 })) });
}

export async function handleParentSettings(request, env, url, now) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/settings') return read(env);
  if (key === 'PUT /api/parent/settings') return write(request, env, now);
  if (key === 'POST /api/parent/family-code/rotate') return rotateFamilyCode(env);
  if (key === 'PUT /api/parent/password') return changePassword(request, env, now);
  if (key === 'GET /api/parent/auth-events') return authEvents(env);
  if (key === 'POST /api/parent/mail/test') {
    // 시험 메일: 결과와 이유를 그대로 알려 준다(부모만 부를 수 있고 하루 한도에 들어간다).
    return json(await sendOnce(env, { date: kstDate(now), kind: 'test', kidId: 0 }, composeTest({ parentUrl: parentUrlOf(url.origin) }), now));
  }
  let m = /^\/api\/parent\/kids\/(\d{1,12})$/.exec(url.pathname);
  if (m && request.method === 'PUT') return updateKid(request, env, now, Number(m[1]));
  if (m && request.method === 'DELETE') return deleteKid(env, Number(m[1]));
  m = /^\/api\/parent\/kids\/(\d{1,12})\/password$/.exec(url.pathname);
  if (m && request.method === 'POST') return resetKidPassword(request, env, Number(m[1]));
  return null;
}
