// 누가 무엇을 볼 수 있는지 정하는 곳. 부모·아이의 요청은 모두 여기서 확인한 가정 번호로만 자료를 찾는다.
import { fail, clientIp } from './http.js';
import { whoIs, deviceLabel } from './auth.js';
import { loginRequired, notFound } from './rules.js';
import { kstDate } from './dates.js';

// 없는 아이디일 때도 같은 시간이 걸리도록 비교해 볼 가짜 저장값
export const DUMMY_PW = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

// 승인 대기·거절·멈춤 상태의 가정에는 로그인되어 있어도 자료를 주지 않는다.
export const familyClosed = () => fail(403, 'FAMILY_CLOSED', '지금은 쓸 수 없어요. 관리자에게 물어보세요');

// 로그인 시도 기록에 적을 접속 정보
export const attemptOf = (request, kind, subject, more = {}) => ({
  kind, subject, ip: clientIp(request), device: deviceLabel(request.headers.get('User-Agent')), ...more,
});

// 관리자 화면의 "마지막으로 쓴 날". 하루에 한 번만 적는다.
async function touch(env, who, now) {
  const today = kstDate(now);
  if (who.family.lastUsed !== today) await env.DB.prepare('UPDATE families SET last_used = ? WHERE id = ?').bind(today, who.familyId).run();
}

// 로그인한 부모. 임시 비밀번호로 들어온 부모는 새 비밀번호를 정하기 전에는 아무것도 할 수 없다.
export async function requireParent(env, request, now, { changing = false } = {}) {
  const who = await whoIs(env, request, 'parent', now);
  if (!who) throw loginRequired();
  if (who.family.status !== 'active') throw familyClosed();
  if (who.mustChange && !changing) throw fail(403, 'PASSWORD_CHANGE', '새 비밀번호를 먼저 정해 주세요');
  await touch(env, who, now);
  return who;
}

// 로그인한 아이의 행을 돌려준다.
export async function requireKid(env, request, now) {
  const who = await whoIs(env, request, 'kid', now);
  if (!who) throw loginRequired();
  if (who.family.status !== 'active') throw familyClosed();
  const kid = await env.DB.prepare('SELECT id, family_id, login_id, name, grade FROM kids WHERE id = ? AND family_id = ?').bind(who.kidId, who.familyId).first();
  if (!kid) throw loginRequired();
  await touch(env, who, now);
  return kid;
}

// 그 가정의 아이. 다른 가정의 아이 번호도 "없음"으로 답한다.
export async function findKid(env, familyId, id) {
  const n = Number(id);
  const kid = Number.isInteger(n) && n >= 1 && n <= 1e12
    ? await env.DB.prepare('SELECT id, family_id, login_id, name, grade FROM kids WHERE id = ? AND family_id = ?').bind(n, familyId).first()
    : null;
  if (!kid) throw notFound();
  return kid;
}
