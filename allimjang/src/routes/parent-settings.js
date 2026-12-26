// 부모 API: 그 가정의 설정, 가족 코드, 아이 계정 관리, 접속 기록.
import { json, readJson } from '../http.js';
import { hashPassword, closeSessions } from '../auth.js';
import { LIMITS, badInput, cleanText, validPassword } from '../rules.js';
import { kstDate, isDate } from '../dates.js';
import { replanOpenItems } from '../days.js';
import { findKid } from '../access.js';
import { assignDefault } from '../curriculum.js';
import { deleteKid, withNewCode } from '../families.js';
import { sendOnce, composeTest, parentUrlOf, recipientsOf } from '../mailer.js';

export const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;
export const isBool = (v) => v === true || v === false;
const isHour = (v) => Number.isInteger(v) && v >= 0 && v <= 23;

// 비밀번호 해시와 발송 창구의 주소·열쇠는 어떤 응답에도 넣지 않는다(준비되었는지 여부만).
async function read(env, who) {
  const [families, kids, parents, invites, relay] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM families WHERE id = ?').bind(who.familyId),
    env.DB.prepare('SELECT id, login_id, name, grade FROM kids WHERE family_id = ? ORDER BY id').bind(who.familyId),
    env.DB.prepare('SELECT id, login_id, is_owner FROM parents WHERE family_id = ? ORDER BY is_owner DESC, id').bind(who.familyId),
    env.DB.prepare('SELECT code, expires_at FROM invites WHERE family_id = ?').bind(who.familyId),
    env.DB.prepare("SELECT COUNT(*) AS n FROM settings WHERE key IN ('relay_url', 'relay_key') AND value <> ''"),
  ]);
  const f = families.results[0];
  const invite = invites.results[0];
  return json({
    familyName: f.name, isOwner: who.isOwner,
    parents: parents.results.map((p) => ({ id: p.id, loginId: p.login_id, isOwner: p.is_owner === 1, isMe: p.id === who.parentId })),
    invite: invite ? { code: invite.code, expiresAt: invite.expires_at } : null,
    vacationStart: f.vacation_start, vacationEnd: f.vacation_end,
    mailTo: recipientsOf(f.mail_to), mailReady: relay.results[0].n === 2,
    mailDone: f.mail_done === 1, mailEvening: f.mail_evening === 1, mailNotstarted: f.mail_notstarted === 1,
    eveningHour: f.evening_hour, notstartedHour: f.notstarted_hour,
    familyCode: f.family_code, signupOpen: f.signup_open === 1,
    kids: kids.results.map((k) => ({ id: k.id, loginId: k.login_id, name: k.name, grade: k.grade })),
  });
}

// 보낸 항목만 고친다. 하나라도 틀리면 아무것도 바꾸지 않는다.
async function write(request, env, now, who) {
  const body = await readJson(request);
  const current = await env.DB.prepare('SELECT vacation_start, vacation_end FROM families WHERE id = ?').bind(who.familyId).first();
  const has = (key) => Object.hasOwn(body, key);

  for (const key of ['vacationStart', 'vacationEnd']) if (has(key) && body[key] !== '' && !isDate(body[key])) throw badInput('방학 날짜가 올바르지 않아요');
  const start = has('vacationStart') ? body.vacationStart : current.vacation_start;
  const end = has('vacationEnd') ? body.vacationEnd : current.vacation_end;
  if (start && end && start > end) throw badInput('방학이 끝나는 날은 시작하는 날보다 뒤여야 해요');

  let mailTo = null;
  if (has('mailTo')) {
    const list = Array.isArray(body.mailTo) ? [...new Set(body.mailTo.map((v) => (typeof v === 'string' ? v.trim() : '')))] : null;
    if (!list || list.length > LIMITS.mailTo) throw badInput('메일 주소는 2개까지 넣을 수 있어요');
    if (!list.every((v) => v.length <= 100 && EMAIL.test(v))) throw badInput('메일 주소가 올바르지 않아요');
    mailTo = JSON.stringify(list);
  }
  const flag = (key) => {
    if (!has(key)) return null;
    if (!isBool(body[key])) throw badInput('켜기·끄기 값이 올바르지 않아요');
    return body[key] ? 1 : 0;
  };
  const hour = (key) => {
    if (!has(key)) return null;
    if (!isHour(body[key])) throw badInput('시각은 0~23 사이의 숫자예요');
    return body[key];
  };
  await env.DB.prepare(
    `UPDATE families SET vacation_start = ?, vacation_end = ?, mail_to = COALESCE(?, mail_to), mail_done = COALESCE(?, mail_done),
            mail_evening = COALESCE(?, mail_evening), mail_notstarted = COALESCE(?, mail_notstarted), signup_open = COALESCE(?, signup_open),
            evening_hour = COALESCE(?, evening_hour), notstarted_hour = COALESCE(?, notstarted_hour) WHERE id = ?`,
  ).bind(start, end, mailTo, flag('mailDone'), flag('mailEvening'), flag('mailNotstarted'), flag('signupOpen'),
    hour('eveningHour'), hour('notstartedHour'), who.familyId).run();
  if (has('vacationStart') || has('vacationEnd')) {
    const { results } = await env.DB.prepare('SELECT id FROM kids WHERE family_id = ?').bind(who.familyId).all();
    for (const kid of results) await replanOpenItems(env, kid.id, kstDate(now));
  }
  return read(env, who);
}

async function rotateFamilyCode(env, who) {
  const familyCode = await withNewCode(6, (code) => env.DB.prepare('UPDATE families SET family_code = ? WHERE id = ?').bind(code, who.familyId).run());
  return json({ familyCode });
}

async function updateKid(request, env, now, who, id) {
  const kid = await findKid(env, who.familyId, id);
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

async function resetKidPassword(request, env, who, id) {
  const kid = await findKid(env, who.familyId, id);
  const body = await readJson(request);
  if (!validPassword(body.password, LIMITS.kidPwMin)) throw badInput('비밀번호는 4자 이상이에요');
  await env.DB.prepare('UPDATE kids SET pw = ? WHERE id = ?').bind(await hashPassword(body.password), kid.id).run();
  await closeSessions(env, { role: 'kid', kidId: kid.id });
  return json({ ok: true });
}

async function authEvents(env, who) {
  const { results } = await env.DB.prepare('SELECT at, kind, subject, ip_prefix, device, ok FROM auth_events WHERE family_id = ? ORDER BY id DESC LIMIT 50')
    .bind(who.familyId).all();
  return json({ events: results.map((e) => ({ at: e.at, kind: e.kind, subject: e.subject, ipPrefix: e.ip_prefix, device: e.device, ok: e.ok === 1 })) });
}

export async function handleParentSettings(request, env, url, now, who) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/settings') return read(env, who);
  if (key === 'PUT /api/parent/settings') return write(request, env, now, who);
  if (key === 'POST /api/parent/family-code/rotate') return rotateFamilyCode(env, who);
  if (key === 'GET /api/parent/auth-events') return authEvents(env, who);
  if (key === 'POST /api/parent/mail/test') {
    // 시험 메일: 결과와 이유를 그대로 알려 준다(부모만 부를 수 있고 하루 한도에 들어간다).
    return json(await sendOnce(env, { date: kstDate(now), kind: 'test', familyId: who.familyId, kidId: 0 }, composeTest({ url: parentUrlOf(url.origin) }), now));
  }
  let m = /^\/api\/parent\/kids\/(\d{1,12})$/.exec(url.pathname);
  if (m && request.method === 'PUT') return updateKid(request, env, now, who, Number(m[1]));
  if (m && request.method === 'DELETE') {
    await deleteKid(env, await findKid(env, who.familyId, Number(m[1])), now);
    return json({ ok: true });
  }
  m = /^\/api\/parent\/kids\/(\d{1,12})\/password$/.exec(url.pathname);
  if (m && request.method === 'POST') return resetKidPassword(request, env, who, Number(m[1]));
  return null;
}
