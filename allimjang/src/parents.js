// 부모 계정의 임시 비밀번호. 대표 부모(같은 가정의 다른 부모에게)와 관리자(대표 부모에게)가 쓴다.
import { hashPassword, closeSessions, logAttempt } from './auth.js';
import { attemptOf } from './access.js';
import { LIMITS, badInput, validPassword } from './rules.js';

// 그 부모의 로그인을 모두 풀고, 다음 로그인에서 새 비밀번호를 정하게 한다.
// 누가 정했는지를 그 가정의 접속 기록에 남긴다(그 가정의 부모 모두에게 보인다).
export async function resetParentPassword(env, request, parent, password, by, now) {
  if (!validPassword(password, LIMITS.parentPwMin)) throw badInput('임시 비밀번호는 8자 이상이에요');
  await env.DB.prepare('UPDATE parents SET pw = ?, must_change = 1 WHERE id = ?').bind(await hashPassword(password), parent.id).run();
  await closeSessions(env, { role: 'parent', parentId: parent.id });
  await logAttempt(env, { ...attemptOf(request, 'pw_reset', `${parent.login_id || '대표 부모'}, 정한 사람 ${by}`), ok: true, familyId: parent.family_id }, now);
}
