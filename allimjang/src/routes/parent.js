// 부모 API (/api/parent/*). 로그인, 새 가정 신청, 초대 코드로 들어오기를 뺀 모든 경로는 승인된 가정의 부모 로그인이 필요하다.
import { json, fail, readJson, later } from '../http.js';
import { getSettings, setSetting } from '../db.js';
import {
  hashPassword, verifyPassword, openSession, whoIs, closeCurrent, clearCookie, claimAttempt, passAttempt, releaseAttempt, logAttempt, ipPrefix,
} from '../auth.js';
import { LIMITS, ID_RULE, badInput, idTaken, tooMany, validPassword, cleanCode, cleanLoginId, cleanText } from '../rules.js';
import { DUMMY_PW, attemptOf, familyClosed, requireParent } from '../access.js';
import { kstDate, kstHour } from '../dates.js';
import { sendAdmin, composeApply } from '../mailer.js';
import { openMailbox } from '../mailbox.js';
import { handleParentTasks } from './parent-tasks.js';
import { handleParentRecords } from './parent-records.js';
import { handleParentSettings } from './parent-settings.js';
import { handleParentFamily } from './parent-family.js';
import { handleParentCurriculum } from './parent-curriculum.js';

const PW_RULE = '비밀번호는 8자 이상이에요';
const MAX_PENDING = 10; // 승인 대기 중인 신청(모두 합쳐)
const MAX_APPLY_PER_DAY = 3; // 같은 접속지에서 하루에 넣을 수 있는 신청

// 옛 구조에서 옮겨 온 대표 부모는 아직 아이디가 없다. 처음 로그인할 때 넣은 아이디로 정해진다.
const withoutId = (env) => env.DB.prepare('SELECT id, family_id, login_id, pw, must_change FROM parents WHERE login_id IS NULL LIMIT 1').first();

async function state(request, env, now) {
  const who = await whoIs(env, request, 'parent', now);
  if (who) return json({ loggedIn: true, status: who.family.status, familyName: who.family.name, mustChange: who.mustChange });
  const settings = await getSettings(env);
  return json({ loggedIn: false, needsId: !!(await withoutId(env)), applyOpen: settings.apply_open === '1' });
}

// 부모 로그인은 접속지별로 센다(남이 일부러 틀려도 부모는 로그인할 수 있게).
async function login(request, env, now) {
  const body = await readJson(request);
  const loginId = cleanLoginId(body.loginId);
  if (!loginId) return badInput(ID_RULE);
  let parent = await env.DB.prepare('SELECT id, family_id, login_id, pw, must_change FROM parents WHERE login_id = ?').bind(loginId).first();
  const naming = !parent;
  if (naming) parent = await withoutId(env);
  // 아이디가 정해지기 전에는 어떤 아이디를 넣어도 같은 계정을 두드리는 것이므로 한데 묶어 센다.
  const subject = naming && parent ? '(아이디를 정하기 전)' : loginId;
  const claim = await claimAttempt(env, attemptOf(request, 'parent_login', subject, { perNetwork: true, familyId: parent ? parent.family_id : null }), now);
  if (!claim) return tooMany();
  const ok = await verifyPassword(typeof body.password === 'string' ? body.password : '', parent ? parent.pw : DUMMY_PW);
  const failed = () => fail(401, 'LOGIN_FAILED', '아이디 또는 비밀번호가 맞지 않아요'); // 잡아 둔 자리가 실패 기록으로 남는다
  if (!parent || !ok) return failed();
  if (naming && body.confirmId !== true) {
    await releaseAttempt(env, claim); // 비밀번호는 맞았다. 틀린 횟수로 세지 않는다
    return fail(409, 'CONFIRM_ID', '이 아이디로 정할지 확인해 주세요');
  }
  if (naming) {
    const r = await env.DB.prepare('UPDATE OR IGNORE parents SET login_id = ? WHERE id = ? AND login_id IS NULL').bind(loginId, parent.id).run();
    if (r.meta.changes !== 1) return failed(); // 그 사이 다른 기기에서 먼저 정했다
  }
  await passAttempt(env, claim);
  // 정시 메일에 넣을 부모 화면 주소(예약 실행에는 요청이 없어 주소를 알 수 없다).
  const origin = new URL(request.url).origin;
  if ((await getSettings(env)).app_origin !== origin) await setSetting(env, 'app_origin', origin);
  const cookie = await openSession(env, { role: 'parent', familyId: parent.family_id, parentId: parent.id }, now);
  return json({ ok: true, loginId }, 200, { 'Set-Cookie': cookie });
}

async function logout(request, env) {
  await closeCurrent(env, request, 'parent');
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie('parent') });
}

const taken = (env, loginId) => env.DB.prepare('SELECT 1 AS x FROM parents WHERE login_id = ?').bind(loginId).first();
const isUnique = (e) => /unique/i.test(String(e && e.message));

// 새 가정 신청: 가정과 대표 부모가 "승인 대기"로 만들어진다. 승인 전에는 이 화면 말고는 아무것도 쓸 수 없다.
async function apply(request, env, url, now, ctx) {
  const body = await readJson(request);
  const settings = await getSettings(env);
  if (settings.apply_open !== '1') return fail(403, 'APPLY_CLOSED', '지금은 새 가정 신청을 받지 않아요');
  const familyName = cleanText(body.familyName, LIMITS.familyName);
  const loginId = cleanLoginId(body.loginId);
  const note = cleanText(body.note, LIMITS.applyNote);
  if (!familyName) return badInput('가정 이름은 1~20자로 적어 주세요');
  if (!loginId) return badInput(ID_RULE);
  if (!validPassword(body.password, LIMITS.parentPwMin)) return badInput(PW_RULE);
  if (!note) return badInput('누구인지 알아볼 수 있게 한마디를 60자까지 적어 주세요');
  if (body.agree !== true) return badInput('개인정보 안내에 동의해야 신청할 수 있어요');

  const attempt = attemptOf(request, 'apply', loginId, { perNetwork: true });
  const at = now.toISOString();
  const net = ipPrefix(attempt.ip);
  const dayAgo = new Date(now.getTime() - 86400000).toISOString();
  const full = () => fail(429, 'APPLY_LIMIT', '지금은 신청을 더 받을 수 없어요. 내일 다시 신청하거나 관리자에게 물어보세요');
  // 한도를 아이디보다 먼저 본다. 거꾸로 하면 한도를 다 쓴 사람이 답의 차이로 어떤 아이디가 있는지 끝없이 알아낼 수 있다.
  const used = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM families WHERE status = 'pending') AS waiting,
            (SELECT COUNT(*) FROM auth_events WHERE kind = 'apply' AND ok = 1 AND ip_prefix = ? AND at > ?) AS today`,
  ).bind(net, dayAgo).first();
  if (used.waiting >= MAX_PENDING || used.today >= MAX_APPLY_PER_DAY) return full();
  const claim = await claimAttempt(env, { ...attempt, subject: 'apply' }, now); // 있는 아이디를 알아내려는 시도를 센다
  if (!claim) return tooMany();
  if (await taken(env, loginId)) return idTaken();
  await releaseAttempt(env, claim);

  const pw = await hashPassword(body.password);
  let r;
  try {
    // 한도 확인, 가정, 대표 부모, 기록이 한 묶음이다. 한꺼번에 들어온 신청도 한도를 넘지 못하고, 가정만 덩그러니 남지 않는다.
    r = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO families (name, status, note, agreed_at, created_at) SELECT ?, 'pending', ?, ?, ?
          WHERE (SELECT COUNT(*) FROM families WHERE status = 'pending') < ?
            AND (SELECT COUNT(*) FROM auth_events WHERE kind = 'apply' AND ok = 1 AND ip_prefix = ? AND at > ?) < ?`,
      ).bind(familyName, note, at, at, MAX_PENDING, net, dayAgo, MAX_APPLY_PER_DAY),
      // 방금 만든 가정에는 아직 부모가 없다. 위에서 만들지 못했으면(한도) 맞는 가정이 없어 아무것도 넣지 않는다.
      env.DB.prepare(
        `INSERT INTO parents (family_id, login_id, pw, is_owner, created_at)
         SELECT id, ?, ?, 1, ? FROM families WHERE status = 'pending' AND NOT EXISTS (SELECT 1 FROM parents p WHERE p.family_id = families.id)`,
      ).bind(loginId, pw, at),
      env.DB.prepare(
        `INSERT INTO auth_events (family_id, at, kind, subject, ip_prefix, device, ok) SELECT family_id, ?, 'apply', login_id, ?, ?, 1 FROM parents WHERE login_id = ?`,
      ).bind(at, net, attempt.device, loginId),
    ]);
  } catch (e) { if (isUnique(e)) return idTaken(); throw e; }
  if (r[1].meta.changes !== 1) return full();

  const parent = await env.DB.prepare('SELECT id, family_id FROM parents WHERE login_id = ?').bind(loginId).first();
  later(ctx, async () => sendAdmin(env, { date: kstDate(now), kind: 'apply', slot: kstHour(now), box: await openMailbox(env, settings) }, composeApply({ adminUrl: `${url.origin}/admin/` }), now));
  const cookie = await openSession(env, { role: 'parent', familyId: parent.family_id, parentId: parent.id }, now);
  return json({ status: 'pending' }, 200, { 'Set-Cookie': cookie });
}

// 초대 코드로 들어오기: 이미 승인된 가정의 다른 부모. 관리자 승인이 필요 없다. 코드는 한 번 쓰면 없어진다.
async function join(request, env, now) {
  const body = await readJson(request);
  const loginId = cleanLoginId(body.loginId);
  if (!loginId) return badInput(ID_RULE);
  if (!validPassword(body.password, LIMITS.parentPwMin)) return badInput(PW_RULE);
  const attempt = attemptOf(request, 'join', loginId, { perNetwork: true });
  const claim = await claimAttempt(env, { ...attempt, subject: 'invite' }, now);
  if (!claim) return tooMany();
  const code = cleanCode(body.inviteCode);
  const at = now.toISOString();
  const wrong = () => fail(403, 'INVITE_CODE', '초대 코드가 맞지 않거나 쓸 수 있는 기간이 지났어요');
  const family = await env.DB.prepare(
    `SELECT f.id, f.status, (SELECT COUNT(*) FROM parents p WHERE p.family_id = f.id) AS parents
       FROM invites i JOIN families f ON f.id = i.family_id WHERE i.code = ? AND i.expires_at > ?`,
  ).bind(code, at).first();
  if (!family) return wrong(); // 잡아 둔 자리가 실패 기록으로 남는다
  await releaseAttempt(env, claim);
  if (family.status !== 'active') return familyClosed();
  if (family.parents >= LIMITS.maxParents) return fail(409, 'PARENTS_FULL', '한 가정의 부모는 4명까지예요');
  if (await taken(env, loginId)) return idTaken();
  let r;
  try {
    r = await env.DB.batch([
      env.DB.prepare('INSERT INTO parents (family_id, login_id, pw, is_owner, created_at) SELECT family_id, ?, ?, 0, ? FROM invites WHERE code = ?')
        .bind(loginId, await hashPassword(body.password), at, code),
      env.DB.prepare('DELETE FROM invites WHERE code = ?').bind(code),
    ]);
  } catch (e) { if (isUnique(e)) return idTaken(); throw e; }
  if (r[0].meta.changes !== 1) return wrong(); // 그 사이 다른 사람이 먼저 썼다
  const parentId = await env.DB.prepare('SELECT id FROM parents WHERE login_id = ?').bind(loginId).first('id');
  await logAttempt(env, { ...attempt, ok: true, familyId: family.id }, now);
  const cookie = await openSession(env, { role: 'parent', familyId: family.id, parentId }, now);
  return json({ status: 'active' }, 200, { 'Set-Cookie': cookie });
}

// 맡지 않는 경로는 null을 돌려준다.
export async function handleParent(request, env, url, now, ctx) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/state') return state(request, env, now);
  if (key === 'POST /api/parent/login') return login(request, env, now);
  if (key === 'POST /api/parent/apply') return apply(request, env, url, now, ctx);
  if (key === 'POST /api/parent/join') return join(request, env, now);
  if (key === 'POST /api/parent/logout') return logout(request, env);

  // 여기부터는 부모 로그인이 있어야 한다. 경로가 있든 없든 로그인부터 확인한다.
  const who = await requireParent(env, request, now, { changing: key === 'PUT /api/parent/password' });
  return (await handleParentTasks(request, env, url, now, who))
    || (await handleParentRecords(request, env, url, now, who))
    || (await handleParentSettings(request, env, url, now, who))
    || (await handleParentFamily(request, env, url, now, who))
    || (await handleParentCurriculum(request, env, url, now, who))
    || null;
}
