// 부모 계정의 임시 비밀번호. 대표 부모(같은 가정의 다른 부모에게)와 관리자(대표 부모에게)가 쓴다.
import { hashPassword, closeSessions, logAttempt } from './auth.js';
import { attemptOf } from './access.js';
import { LIMITS, badInput, validPassword } from './rules.js';

// 그 부모의 로그인을 모두 풀고, 다음 로그인에서 새 비밀번호를 정하게 한다.
// 누가 정했는지를 그 가정의 접속 기록에 남긴다(그 가정의 부모 모두에게 보인다).
export async function resetParentPassword(env, request, parent, password, by, now) {
  if (!validPassword(password, LIMITS.parentPwMin)) throw badInput('임시 비밀번호는 8자 이상이에요');
  await env.DB.batch([
    env.DB.prepare('UPDATE parents SET pw = ?, must_change = 1 WHERE id = ?').bind(await hashPassword(password), parent.id),
    // 그 계정에 다른 사람이 들어와 있었다면 초대 코드도 보았을 것이다. 함께 없앤다.
    env.DB.prepare('DELETE FROM invites WHERE family_id = ?').bind(parent.family_id),
  ]);
  await closeSessions(env, { role: 'parent', parentId: parent.id });
  await logAttempt(env, { ...attemptOf(request, 'pw_reset', `${parent.login_id || '대표 부모'}, 정한 사람 ${by}`), ok: true, familyId: parent.family_id }, now);
}
