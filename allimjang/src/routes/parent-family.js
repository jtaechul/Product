// 부모 API: 가정 이름, 부모 계정, 초대 코드, 내 비밀번호, 가정 전체 지우기.
import { json, fail, readJson } from '../http.js';
import { hashPassword, verifyPassword, openSession, closeSessions, clearCookie, claimAttempt, releaseAttempt } from '../auth.js';
import { LIMITS, badInput, notFound, tooMany, cleanText, validPassword } from '../rules.js';
import { attemptOf } from '../access.js';
import { deleteFamily, withNewCode } from '../families.js';
import { resetParentPassword } from '../parents.js';

const INVITE_DAYS = 7;
const ownerOnly = () => fail(403, 'OWNER_ONLY', '대표 부모만 할 수 있어요');

async function rename(request, env, who) {
  const name = cleanText((await readJson(request)).name, LIMITS.familyName);
  if (!name) throw badInput('가정 이름은 1~20자로 적어 주세요');
  await env.DB.prepare('UPDATE families SET name = ? WHERE id = ?').bind(name, who.familyId).run();
  return json({ name });
}

// 초대 코드는 가정마다 하나다. 새로 만들면 앞의 코드는 못 쓰게 된다.
async function invite(env, now, who) {
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM parents WHERE family_id = ?').bind(who.familyId).first('n');
  if (count >= LIMITS.maxParents) return fail(409, 'PARENTS_FULL', '한 가정의 부모는 4명까지예요');
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86400000).toISOString();
  const code = await withNewCode(8, (c) => env.DB.prepare(
    'INSERT INTO invites (family_id, code, expires_at) VALUES (?, ?, ?) ON CONFLICT(family_id) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at',
  ).bind(who.familyId, c, expiresAt).run());
  return json({ code, expiresAt });
}

// 대표 부모가 다루는 다른 부모. 자기 자신과 다른 가정의 부모는 "없음"으로 답한다.
async function otherParent(env, who, id) {
  if (!who.isOwner) throw ownerOnly();
  const parent = await env.DB.prepare('SELECT id, family_id, login_id FROM parents WHERE id = ? AND family_id = ? AND id <> ?').bind(id, who.familyId, who.parentId).first();
  if (!parent) throw notFound();
  return parent;
}

async function removeParent(env, who, id) {
  const parent = await otherParent(env, who, id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE role = ? AND parent_id = ?').bind('parent', parent.id),
    env.DB.prepare('DELETE FROM parents WHERE id = ?').bind(parent.id),
    env.DB.prepare('DELETE FROM invites WHERE family_id = ?').bind(who.familyId), // 그 부모가 본 초대 코드로 다시 들어오지 못하게
  ]);
  return json({ ok: true });
}

async function resetParent(request, env, now, who, id) {
  const parent = await otherParent(env, who, id);
  await resetParentPassword(env, request, parent, (await readJson(request)).password, who.loginId, now);
  return json({ ok: true });
}

// 내 비밀번호 바꾸기: 다른 기기의 내 로그인은 모두 풀리고, 바꾼 기기는 새 로그인으로 이어진다.
async function changePassword(request, env, now, who) {
  const body = await readJson(request);
  const claim = await claimAttempt(env, attemptOf(request, 'parent_login', who.loginId, { perNetwork: true, familyId: who.familyId }), now);
  if (!claim) return tooMany();
  const pw = await env.DB.prepare('SELECT pw FROM parents WHERE id = ?').bind(who.parentId).first('pw');
  if (!(await verifyPassword(typeof body.current === 'string' ? body.current : '', pw || ''))) {
    return fail(401, 'LOGIN_FAILED', '지금 비밀번호가 맞지 않아요'); // 잡아 둔 자리가 실패 기록으로 남는다
  }
  await releaseAttempt(env, claim);
  if (!validPassword(body.next, LIMITS.parentPwMin)) throw badInput('새 비밀번호는 8자 이상이에요');
  if (body.next === body.current) throw badInput('지금과 다른 비밀번호를 정해 주세요');
  await env.DB.prepare('UPDATE parents SET pw = ?, must_change = 0 WHERE id = ?').bind(await hashPassword(body.next), who.parentId).run();
  await closeSessions(env, { role: 'parent', parentId: who.parentId });
  const cookie = await openSession(env, { role: 'parent', familyId: who.familyId, parentId: who.parentId }, now);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

// 가정 전체 지우기: 대표 부모가 가정 이름을 그대로 적어야 한다.
async function removeFamily(request, env, now, who) {
  if (!who.isOwner) throw ownerOnly();
  const { name } = await readJson(request);
  if (typeof name !== 'string' || name.trim() !== who.family.name) throw badInput('가정 이름이 달라 지우지 않았어요');
  await deleteFamily(env, who.familyId, now);
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie('parent') });
}

export async function handleParentFamily(request, env, url, now, who) {
  const key = `${request.method} ${url.pathname}`;
  if (key === 'PUT /api/parent/password') return changePassword(request, env, now, who);
  if (key === 'PUT /api/parent/family') return rename(request, env, who);
  if (key === 'POST /api/parent/family/delete') return removeFamily(request, env, now, who);
  if (key === 'POST /api/parent/invite') return invite(env, now, who);
  let m = /^\/api\/parent\/parents\/(\d{1,12})$/.exec(url.pathname);
  if (m && request.method === 'DELETE') return removeParent(env, who, Number(m[1]));
  m = /^\/api\/parent\/parents\/(\d{1,12})\/password$/.exec(url.pathname);
  if (m && request.method === 'POST') return resetParent(request, env, now, who, Number(m[1]));
  return null;
}
