// 부모 API (/api/parent/*). state·setup·login 을 뺀 모든 경로는 부모 로그인이 필요하다.
import { json, fail, readJson, clientIp } from '../http.js';
import { getSettings, setSetting, deleteSetting } from '../db.js';
import {
  hashPassword, verifyPassword, openSession, whoIs, closeCurrent, clearCookie, claimAttempt, passAttempt, releaseAttempt, logAttempt, deviceLabel,
} from '../auth.js';
import { LIMITS, badInput, loginRequired, tooMany, validPassword, cleanCode, sameText } from '../rules.js';
import { handleParentTasks } from './parent-tasks.js';
import { handleParentRecords } from './parent-records.js';
import { handleParentSettings } from './parent-settings.js';
import { handleParentCurriculum } from './parent-curriculum.js';

const attemptOf = (request, kind) => ({
  kind, subject: 'parent', ip: clientIp(request), device: deviceLabel(request.headers.get('User-Agent')),
  perNetwork: kind === 'parent_login', // 부모 로그인은 접속지별로 센다(남이 일부러 틀려도 부모는 로그인할 수 있게)
});

// 부모로 로그인한 요청이 아니면 401 응답을 throw 한다.
export async function requireParent(env, request, now) {
  if (!(await whoIs(env, request, 'parent', now))) throw loginRequired();
}

async function state(request, env, now) {
  const settings = await getSettings(env);
  return json({ needsSetup: !settings.parent_pw, loggedIn: !!(await whoIs(env, request, 'parent', now)) });
}

// 첫 실행: 설치 코드를 아는 사람만 부모 비밀번호를 정할 수 있다. 한 번 쓰면 코드는 지운다.
async function setup(request, env, now) {
  const body = await readJson(request);
  const settings = await getSettings(env);
  if (settings.parent_pw) return fail(409, 'ALREADY_SETUP', '이미 설정을 마쳤어요. 로그인해 주세요');
  const attempt = attemptOf(request, 'setup');
  const claim = await claimAttempt(env, attempt, now);
  if (!claim) return tooMany();
  if (!settings.setup_code || !sameText(cleanCode(body.setupCode), settings.setup_code)) return fail(403, 'SETUP_CODE', '설치 코드가 맞지 않아요');
  await releaseAttempt(env, claim); // 코드가 맞았다. 설치 성공은 아래에서 적는다
  if (!validPassword(body.password, LIMITS.parentPwMin)) return badInput('비밀번호는 8자 이상이에요');
  const r = await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('parent_pw', ?)")
    .bind(await hashPassword(body.password)).run();
  if (r.meta.changes !== 1) return fail(409, 'ALREADY_SETUP', '이미 설정을 마쳤어요. 로그인해 주세요');
  await deleteSetting(env, 'setup_code');
  await logAttempt(env, { ...attempt, ok: true }, now);
  await setSetting(env, 'app_origin', new URL(request.url).origin);
  const cookie = await openSession(env, { role: 'parent' }, now);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function login(request, env, now) {
  const body = await readJson(request);
  const attempt = attemptOf(request, 'parent_login');
  const claim = await claimAttempt(env, attempt, now);
  if (!claim) return tooMany();
  const settings = await getSettings(env);
  const ok = !!settings.parent_pw
    && await verifyPassword(typeof body.password === 'string' ? body.password : '', settings.parent_pw);
  if (!ok) return fail(401, 'LOGIN_FAILED', '비밀번호가 맞지 않아요'); // 잡아 둔 자리가 실패 기록으로 남는다
  await passAttempt(env, claim);
  // 정시 메일에 넣을 부모 화면 주소(예약 실행에는 요청이 없어 주소를 알 수 없다).
  if (settings.app_origin !== new URL(request.url).origin) await setSetting(env, 'app_origin', new URL(request.url).origin);
  const cookie = await openSession(env, { role: 'parent' }, now);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function logout(request, env) {
  await closeCurrent(env, request, 'parent');
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie('parent') });
}

// 맡지 않는 경로는 null을 돌려준다.
export async function handleParent(request, env, url, now, ctx) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'GET /api/parent/state') return state(request, env, now);
  if (key === 'POST /api/parent/setup') return setup(request, env, now);
  if (key === 'POST /api/parent/login') return login(request, env, now);
  if (key === 'POST /api/parent/logout') return logout(request, env);

  // 여기부터는 부모 로그인이 있어야 한다. 경로가 있든 없든 로그인부터 확인한다.
  await requireParent(env, request, now);
  return (await handleParentTasks(request, env, url, now))
    || (await handleParentRecords(request, env, url, now))
    || (await handleParentSettings(request, env, url, now))
    || (await handleParentCurriculum(request, env, url, now))
    || null;
}
