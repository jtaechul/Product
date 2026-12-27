// 가정을 만들고 지우는 일. 관리자 화면, 부모 화면, 정시 작업이 함께 쓴다.
import { randomCode } from './db.js';
import { backupDrops } from './schema.js';

const KEEP_UNDECIDED_DAYS = 7; // 승인 대기·거절 상태로 남겨 두는 날 수
const MIGRATED_FAMILY = 1; // 옛 구조에서 옮겨 온 가정. 보관용 표에는 이 가정의 자료만 들어 있다.

// 앱 전체에서 겹치지 않는 코드를 정할 때까지 다시 뽑는다(겹칠 일은 거의 없다).
export async function withNewCode(length, save) {
  for (let tries = 0; ; tries += 1) {
    const code = randomCode(length);
    try { await save(code); return code; } catch (e) {
      if (tries >= 4 || !/unique/i.test(String(e && e.message))) throw e;
    }
  }
}

async function dropPhotos(env, rows) {
  for (const row of rows) await env.PHOTOS.delete(row.photo_key);
}

// 아이 계정과 그 아이의 기록·사진·로그인을 모두 지운다.
export async function deleteKid(env, kid, now) {
  const { results } = await env.DB.prepare('SELECT photo_key FROM day_items WHERE kid_id = ? AND photo_key IS NOT NULL AND photo_until > ?')
    .bind(kid.id, now.toISOString()).all();
  await dropPhotos(env, results);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM day_items WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM quizzes WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM days WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM tasks WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare('DELETE FROM skips WHERE kid_id = ?').bind(kid.id),
    env.DB.prepare("DELETE FROM sessions WHERE role = 'kid' AND kid_id = ?").bind(kid.id),
    env.DB.prepare('DELETE FROM mail_log WHERE kid_id = ? AND family_id = ?').bind(kid.id, kid.family_id),
    // 접속 기록에 남은 이 아이의 아이디(로그인 시도, 가입 성공)도 지운다.
    env.DB.prepare("DELETE FROM auth_events WHERE subject = ? AND (kind = 'kid_login' OR (kind = 'signup' AND ok = 1))").bind(kid.login_id),
    env.DB.prepare('DELETE FROM kids WHERE id = ?').bind(kid.id),
    ...(kid.family_id === MIGRATED_FAMILY ? backupDrops(env) : []), // 옮기기 전 사본에도 이 아이의 자료가 있다
  ]);
}

// 가정 전체를 지운다: 부모·아이 계정, 과제, 기록, 사진, 로그인, 접속 기록.
export async function deleteFamily(env, familyId, now) {
  const { results } = await env.DB.prepare('SELECT photo_key FROM day_items WHERE family_id = ? AND photo_key IS NOT NULL AND photo_until > ?')
    .bind(familyId, now.toISOString()).all();
  await dropPhotos(env, results);
  await env.DB.batch([
    // 계정이 생기기 전의 로그인 시도에는 가정 번호가 없으므로 아이디로도 찾는다.
    env.DB.prepare(
      `DELETE FROM auth_events WHERE family_id = ? OR (kind = 'kid_login' AND subject IN (SELECT login_id FROM kids WHERE family_id = ?))
          OR (kind = 'parent_login' AND subject IN (SELECT login_id FROM parents WHERE family_id = ?))`,
    ).bind(familyId, familyId, familyId),
    env.DB.prepare('DELETE FROM day_items WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM quizzes WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM days WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM tasks WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM skips WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM mail_log WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM sessions WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM invites WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM kids WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM parents WHERE family_id = ?').bind(familyId),
    env.DB.prepare('DELETE FROM families WHERE id = ?').bind(familyId),
    ...(familyId === MIGRATED_FAMILY ? backupDrops(env) : []),
  ]);
}

// 7일이 지난 승인 대기·거절 신청을 지운다. 이 상태의 가정에는 부모 계정과 로그인만 있다.
// 한 번에 두 건씩만 지운다. 나머지는 10분 뒤의 다음 실행이 지운다(한 번 실행의 요청 수 한도).
export async function removeUndecided(env, now) {
  const before = new Date(now.getTime() - KEEP_UNDECIDED_DAYS * 86400000).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT id FROM families WHERE status IN ('pending', 'rejected') AND COALESCE(decided_at, created_at) < ? LIMIT 2",
  ).bind(before).all();
  for (const { id } of results) await deleteFamily(env, id, now);
}
