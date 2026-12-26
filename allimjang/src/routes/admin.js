// 관리자 API (/api/admin/*): 가입 신청 승인, 가정 멈추기·지우기, 메일을 내보낼 지메일 연결.
// 아이 이름, 과제, 기록, 소감, 사진을 내려 주는 요청은 이 파일에 만들지 않는다(가정마다 몇 명인지만 센다).
import { json, fail, readJson } from '../http.js';
import { getSettings, setSetting, deleteSetting } from '../db.js';
import {
  hashPassword, verifyPassword, openSession, whoIs, closeCurrent, closeSessions, clearCookie, claimAttempt, passAttempt, releaseAttempt, logAttempt,
} from '../auth.js';
import { LIMITS, badInput, loginRequired, notFound, tooMany, validPassword, cleanCode, sameText } from '../rules.js';
import { attemptOf } from '../access.js';
import { kstDate } from '../dates.js';
import { deleteFamily, withNewCode } from '../families.js';
import { resetParentPassword } from '../parents.js';
import { TOTAL_DAILY, sendAdmin, sentToday, composeLinked } from '../mailer.js';
import { saveMailbox, openMailbox, forgetMailbox } from '../mailbox.js';
import { isBool } from './parent-settings.js';

const MAX_FAMILIES = 30; // 관리자가 올릴 수 있는 가정 수 상한
const PW_RULE = '관리자 비밀번호는 8자 이상이에요';
const attempt = (request, kind) => attemptOf(request, kind, 'admin', { perNetwork: true });

async function state(request, env, now) {
  const settings = await getSettings(env);
  return json({ needsSetup: !settings.admin_pw, loggedIn: !!(await whoIs(env, request, 'admin', now)) });
}

// 처음 한 번: 설치 코드를 아는 사람만 관리자 비밀번호를 정할 수 있다. 한 번 쓰면 코드는 지운다.
async function setup(request, env, now) {
  const body = await readJson(request);
  const settings = await getSettings(env);
  const already = () => fail(409, 'ALREADY_SETUP', '이미 설정을 마쳤어요. 로그인해 주세요');
  if (settings.admin_pw) return already();
  const claim = await claimAttempt(env, attempt(request, 'admin_setup'), now);
  if (!claim) return tooMany();
  if (!settings.admin_setup_code || !sameText(cleanCode(body.setupCode), settings.admin_setup_code)) return fail(403, 'SETUP_CODE', '설치 코드가 맞지 않아요');
  await releaseAttempt(env, claim); // 코드가 맞았다. 설치 성공은 아래에서 적는다
  if (!validPassword(body.password, LIMITS.adminPwMin)) return badInput(PW_RULE);
  const r = await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('admin_pw', ?)").bind(await hashPassword(body.password)).run();
  if (r.meta.changes !== 1) return already();
  await deleteSetting(env, 'admin_setup_code');
  await logAttempt(env, { ...attempt(request, 'admin_setup'), ok: true }, now);
  return json({ ok: true }, 200, { 'Set-Cookie': await openSession(env, { role: 'admin' }, now) });
}

async function login(request, env, now) {
  const body = await readJson(request);
  const claim = await claimAttempt(env, attempt(request, 'admin_login'), now);
  if (!claim) return tooMany();
  const { admin_pw: pw } = await getSettings(env);
  if (!pw || !(await verifyPassword(typeof body.password === 'string' ? body.password : '', pw))) return fail(401, 'LOGIN_FAILED', '비밀번호가 맞지 않아요');
  await passAttempt(env, claim);
  return json({ ok: true }, 200, { 'Set-Cookie': await openSession(env, { role: 'admin' }, now) });
}

async function logout(request, env) {
  await closeCurrent(env, request, 'admin');
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie('admin') });
}

async function changePassword(request, env, now) {
  const body = await readJson(request);
  const claim = await claimAttempt(env, attempt(request, 'admin_login'), now);
  if (!claim) return tooMany();
  const { admin_pw: pw } = await getSettings(env);
  if (!(await verifyPassword(typeof body.current === 'string' ? body.current : '', pw))) return fail(401, 'LOGIN_FAILED', '지금 비밀번호가 맞지 않아요');
  await releaseAttempt(env, claim);
  if (!validPassword(body.next, LIMITS.adminPwMin)) return badInput(PW_RULE);
  await setSetting(env, 'admin_pw', await hashPassword(body.next));
  await closeSessions(env, { role: 'admin' });
  return json({ ok: true }, 200, { 'Set-Cookie': await openSession(env, { role: 'admin' }, now) });
}

// ───────── 가정 ─────────
async function families(env) {
  const { results } = await env.DB.prepare(
    `SELECT f.id, f.name, f.status, f.note, f.created_at, f.decided_at, f.last_used,
            (SELECT COUNT(*) FROM parents p WHERE p.family_id = f.id) AS parents, (SELECT COUNT(*) FROM kids k WHERE k.family_id = f.id) AS kids,
            (SELECT p.login_id FROM parents p WHERE p.family_id = f.id AND p.is_owner = 1) AS owner
       FROM families f ORDER BY f.id`,
  ).all();
  return json({ families: results.map((f) => ({
    id: f.id, name: f.name, status: f.status, note: f.note, owner: f.owner, parents: f.parents, kids: f.kids,
    createdAt: f.created_at, decidedAt: f.decided_at, lastUsed: f.last_used || null,
  })) });
}

async function findFamily(env, id) {
  const family = await env.DB.prepare('SELECT id, name, status FROM families WHERE id = ?').bind(id).first();
  if (!family) throw notFound();
  return family;
}

const changed = (r) => { if (r.meta.changes !== 1) throw fail(409, 'STATUS_CHANGED', '그 사이 상태가 바뀌었어요. 새로 불러와 확인해 주세요'); };

// 사용 중으로 바꾼다(승인, 다시 쓰기). 상한을 넘기지 않는다. 가족 코드가 아직 없으면 이때 만든다.
async function activate(env, now, family, from) {
  if (!from.includes(family.status)) throw fail(409, 'STATUS_CHANGED', '그 사이 상태가 바뀌었어요. 새로 불러와 확인해 주세요');
  await withNewCode(6, async (code) => {
    const r = await env.DB.prepare(
      `UPDATE families SET status = 'active', family_code = COALESCE(family_code, ?), decided_at = ? WHERE id = ? AND status = ?
          AND (SELECT COUNT(*) FROM families WHERE status = 'active') < CAST((SELECT value FROM settings WHERE key = 'max_families') AS INTEGER)`,
    ).bind(code, now.toISOString(), family.id, family.status).run();
    if (r.meta.changes !== 1) throw fail(409, 'FAMILIES_FULL', '가정 수가 상한에 닿았어요. 운영 설정에서 상한을 올린 뒤 다시 해 주세요');
  });
}

async function act(request, env, now, id, action) {
  const family = await findFamily(env, id);
  const at = now.toISOString();
  if (action === 'approve') await activate(env, now, family, ['pending', 'rejected']);
  else if (action === 'resume') await activate(env, now, family, ['paused']);
  else if (action === 'reject') changed(await env.DB.prepare("UPDATE families SET status = 'rejected', decided_at = ? WHERE id = ? AND status = 'pending'").bind(at, id).run());
  else if (action === 'pause') changed(await env.DB.prepare("UPDATE families SET status = 'paused', decided_at = ? WHERE id = ? AND status = 'active'").bind(at, id).run());
  else if (action === 'delete') {
    const { name } = await readJson(request);
    if (typeof name !== 'string' || name.trim() !== family.name) throw badInput('가정 이름이 달라 지우지 않았어요');
    await deleteFamily(env, id, now);
  } else {
    // 대표 부모 임시 비밀번호. 그 가정의 접속 기록에 관리자가 정했다고 남는다.
    const owner = await env.DB.prepare('SELECT id, family_id, login_id FROM parents WHERE family_id = ? AND is_owner = 1').bind(id).first();
    if (!owner) throw notFound();
    await resetParentPassword(env, request, owner, (await readJson(request)).password, '관리자', now);
  }
  return json({ ok: true });
}

// ───────── 운영 설정 ─────────
async function readSettings(env, now) {
  const s = await getSettings(env);
  const date = kstDate(now);
  const sent = await sentToday(env, date);
  return json({
    applyOpen: s.apply_open === '1', maxFamilies: Number(s.max_families), maxFamiliesTop: MAX_FAMILIES,
    adminMail: s.admin_mail || '', mailOn: !!s.mail_pass, mailBroken: !!s.mail_broken,
    mailToday: sent, mailLimit: TOTAL_DAILY, mailLimitReached: sent >= TOTAL_DAILY || s.mail_limit_date === date,
    cronLastRun: s.cron_last_run || null,
  });
}

// 보낸 항목만 고친다. 하나라도 틀리면 아무것도 바꾸지 않는다.
async function writeSettings(request, env, now) {
  const body = await readJson(request);
  const has = (key) => Object.hasOwn(body, key);
  const next = {};
  if (has('applyOpen')) {
    if (!isBool(body.applyOpen)) throw badInput('켜기·끄기 값이 올바르지 않아요');
    next.apply_open = body.applyOpen ? '1' : '0';
  }
  if (has('maxFamilies')) {
    if (!Number.isInteger(body.maxFamilies) || body.maxFamilies < 1 || body.maxFamilies > MAX_FAMILIES) throw badInput('가정 수 상한은 1~30이에요');
    next.max_families = String(body.maxFamilies);
  }
  for (const [key, value] of Object.entries(next)) await setSetting(env, key, value);
  return readSettings(env, now);
}

const testMail = (env, url, now, box) => sendAdmin(env, { date: kstDate(now), kind: 'test', slot: -now.getTime(), box }, composeLinked({ parentUrl: `${url.origin}/parent/`, adminUrl: `${url.origin}/admin/` }), now);

// 지메일 연결: 넣은 주소와 암호로 시험 메일을 보내 보고, 나갔을 때만 저장한다(틀린 암호를 저장해 두지 않는다).
async function connectMail(request, env, url, now) {
  const body = await readJson(request);
  const user = typeof body.mail === 'string' ? body.mail.trim().toLowerCase() : '';
  const pass = typeof body.pass === 'string' ? body.pass.replace(/\s/g, '').toLowerCase() : ''; // 구글은 네 글자씩 띄어서 보여 준다
  if (!/^[a-z0-9.+_-]{1,64}@gmail\.com$/.test(user)) throw badInput('@gmail.com 으로 끝나는 지메일 주소를 넣어 주세요');
  if (!/^[a-z]{16}$/.test(pass)) throw badInput('구글이 만들어 준 영어 16글자를 모두 붙여 넣어 주세요. 평소 쓰는 구글 비밀번호가 아니에요');
  const result = await testMail(env, url, now, { user, pass, trial: true });
  if (result.sent) await saveMailbox(env, { user, pass });
  return json(result);
}

// 관리자 로그인과 가입 신청의 최근 기록만 보인다(각 가정의 기록은 그 가정의 부모만 본다).
async function authEvents(env) {
  const { results } = await env.DB.prepare(
    "SELECT at, kind, subject, ip_prefix, device, ok FROM auth_events WHERE kind IN ('admin_setup', 'admin_login', 'apply') ORDER BY id DESC LIMIT 50",
  ).all();
  return json({ events: results.map((e) => ({ at: e.at, kind: e.kind, subject: e.subject, ipPrefix: e.ip_prefix, device: e.device, ok: e.ok === 1 })) });
}

// 맡지 않는 경로는 null을 돌려준다.
export async function handleAdmin(request, env, url, now) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/admin/state') return state(request, env, now);
  if (key === 'POST /api/admin/setup') return setup(request, env, now);
  if (key === 'POST /api/admin/login') return login(request, env, now);
  if (key === 'POST /api/admin/logout') return logout(request, env);

  if (!(await whoIs(env, request, 'admin', now))) throw loginRequired();
  if (key === 'GET /api/admin/families') return families(env);
  if (key === 'GET /api/admin/settings') return readSettings(env, now);
  if (key === 'PUT /api/admin/settings') return writeSettings(request, env, now);
  if (key === 'PUT /api/admin/password') return changePassword(request, env, now);
  if (key === 'POST /api/admin/mail/test') return json(await testMail(env, url, now, await openMailbox(env, await getSettings(env))));
  if (key === 'PUT /api/admin/mail') return connectMail(request, env, url, now);
  if (key === 'DELETE /api/admin/mail') { await forgetMailbox(env); return readSettings(env, now); }
  if (key === 'GET /api/admin/auth-events') return authEvents(env);
  const m = /^\/api\/admin\/families\/(\d{1,12})\/(approve|reject|pause|resume|delete|owner-password)$/.exec(url.pathname);
  if (m && request.method === 'POST') return act(request, env, now, Number(m[1]), m[2]);
  return null;
}
