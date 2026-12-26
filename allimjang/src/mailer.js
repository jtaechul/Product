// 메일 문구와 발송. 다른 모듈은 이 파일의 함수만 부른다(발송 수단을 바꿀 때 여기만 고친다).
import { setSetting } from './db.js';

export const RELAY_PREFIX = 'https://script.google.com/';
// 하루 한도는 받는 사람 수로 센다(한 통을 두 주소로 보내면 2).
export const FAMILY_DAILY = 8;
export const TOTAL_DAILY = 90;
// 메일 종류와 그것을 켜고 끄는 설정 이름. null은 끌 수 없는 메일.
const SWITCH_OF = { done: 'mail_done', evening: 'mail_evening', notstarted: 'mail_notstarted', curriculum: null, test: null };

// 발송 창구(구글 앱스 스크립트)에 메일 한 통을 맡긴다. 실패해도 throw 하지 않는다.
export async function deliver(relay, mail, fetchImpl = fetch) {
  if (!relay || typeof relay.url !== 'string' || !relay.url.startsWith(RELAY_PREFIX) || !relay.key) {
    return { ok: false, reason: 'BAD_RELAY' };
  }
  if (!Array.isArray(mail.to) || mail.to.length === 0) return { ok: false, reason: 'NO_RECIPIENT' };
  try {
    const res = await fetchImpl(relay.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: relay.key, to: mail.to, subject: mail.subject, text: mail.text }),
      redirect: 'follow',
    });
    // 창구는 메일을 보낸 뒤 다른 주소로 넘겨 답한다. 넘겨지기 전에 거절됐으면 보내지 않은 것이 분명해 다시 보내도 된다.
    if (!res.ok) return { ok: false, reason: 'RELAY_HTTP_' + res.status, notSent: !res.redirected };
    const data = await res.json().catch(() => null);
    return data && data.ok === true ? { ok: true } : { ok: false, reason: 'RELAY_REFUSED' };
  } catch {
    return { ok: false, reason: 'RELAY_UNREACHABLE' };
  }
}

// ----- 문구(일반 글자만. 사진 주소와 비밀 값은 넣지 않는다) -----
const subjectOf = (text) => `[방학 알림장] ${text}`.replace(/[\r\n\t]+/g, ' ').slice(0, 150);
const closing = (parentUrl, lead) => (parentUrl ? ['', lead, parentUrl] : []);
const body = (lines) => lines.join('\n');

// 알림에는 했는지 안 했는지만 적는다. 과제 이름과 아이가 적은 소감은 부모 화면에서만 본다(사용자 결정).
export function composeDone({ kidName, label, total, streak, parentUrl }) {
  const lines = [`${kidName} 어린이가 ${label} 과제 ${total}개를 모두 끝냈습니다. 연속 도장 ${streak}일입니다.`];
  lines.push(...closing(parentUrl, '소감과 인증 사진은 부모 화면에서 볼 수 있습니다.'));
  return { subject: subjectOf(`${kidName} 오늘 과제를 모두 끝냈습니다 (${label})`), text: body(lines) };
}

export function composeEvening({ label, kids, parentUrl }) {
  const lines = [`${label} 저녁 요약입니다.`, ''];
  for (const kid of kids) {
    const state = kid.done >= kid.total ? '모두 끝냄' : kid.done === 0 ? '아직 시작하지 않음' : `${kid.total - kid.done}개 남음`;
    lines.push(`${kid.name}: ${kid.total}개 중 ${kid.done}개 완료 (${state}), 연속 도장 ${kid.streak}일`);
  }
  lines.push(...closing(parentUrl, '자세한 기록은 부모 화면에서 볼 수 있습니다.'));
  return { subject: subjectOf(`저녁 요약 (${label})`), text: body(lines) };
}

export function composeNotStarted({ label, names, parentUrl }) {
  const lines = [`${label}, 지금까지 도장을 하나도 찍지 않은 아이가 있습니다.`, '', ...names.map((name) => `- ${name}`)];
  lines.push(...closing(parentUrl, '오늘 과제는 부모 화면에서 볼 수 있습니다.'));
  return { subject: subjectOf(`아직 시작하지 않았습니다: ${names.join(', ')} (${label})`), text: body(lines) };
}

export function composeCurriculum({ kidName, grade, courses, parentUrl }) {
  const lines = [
    `${kidName} 어린이가 ${grade}학년으로 알림장을 시작했습니다.`,
    '학년에 맞춰 아래 EBS 강의를 날마다 배정했습니다. 토요일과 일요일은 줄여서 합니다.', '',
    ...courses.map((title) => `- ${title}`),
  ];
  lines.push(...closing(parentUrl, '강좌와 요일은 부모 화면의 EBS 탭에서 바꿀 수 있습니다.'));
  return { subject: subjectOf(`${kidName} EBS 강의를 배정했습니다`), text: body(lines) };
}

export function composeTest({ url, lead = '부모 화면 주소' }) {
  const lines = ['방학 알림장의 시험 메일입니다. 이 메일이 보이면 메일 알림 설정이 끝난 것입니다.'];
  lines.push(...closing(url, lead));
  return { subject: subjectOf('시험 메일'), text: body(lines) };
}

// 관리자에게 가는 알림. 누가 신청했는지는 넣지 않는다.
export function composeApply({ adminUrl }) {
  const lines = ['방학 알림장에 새 가입 신청이 있습니다.', ...closing(adminUrl, '관리자 화면에서 승인하거나 거절할 수 있습니다.')];
  return { subject: subjectOf('새 가입 신청이 있습니다'), text: body(lines) };
}

// ----- 보내는 조건 -----
export function recipientsOf(text) {
  try { const list = JSON.parse(text || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

// 부모 화면 주소. 정시 실행에는 요청이 없으므로 부모가 로그인할 때 적어 둔 출처를 쓴다.
export const parentUrlOf = (origin) => (origin ? `${origin}/parent/` : '');

export const relayOf = (app) => ({ url: app.relay_url || '', key: app.relay_key || '' });

// 한 가정의 메일 설정과 앱 전체의 발송 창구를 한 번에 읽는다.
async function mailSetup(env, familyId) {
  const [family, app] = await env.DB.batch([
    env.DB.prepare('SELECT mail_to, mail_done, mail_evening, mail_notstarted FROM families WHERE id = ?').bind(familyId),
    env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('relay_url', 'relay_key')"),
  ]);
  return { family: family.results[0] || {}, relay: relayOf(Object.fromEntries(app.results.map((r) => [r.key, r.value]))) };
}

// 보내기 전에 자리를 잡는다. 같은 (날짜, 종류, 가정, 아이)는 한 번만, 그리고 하루 한도 안에서만 잡힌다.
// 잡았으면 null, 아니면 이유를 돌려준다.
async function claimSlot(env, { date, kind, familyId, kidId, rcpt }, now) {
  const r = await env.DB.prepare(
    `INSERT OR IGNORE INTO mail_log (date, kind, family_id, kid_id, rcpt, sent_at)
     SELECT ?, ?, ?, ?, ?, ?
      WHERE (SELECT COALESCE(SUM(rcpt), 0) FROM mail_log WHERE date = ?) + ? <= ?
        AND (? = 0 OR (SELECT COALESCE(SUM(rcpt), 0) FROM mail_log WHERE date = ? AND family_id = ?) + ? <= ?)`,
  ).bind(date, kind, familyId, kidId, rcpt, now.toISOString(), date, rcpt, TOTAL_DAILY, familyId, date, familyId, rcpt, FAMILY_DAILY).run();
  if (r.meta.changes === 1) return null;
  if (await env.DB.prepare('SELECT 1 AS x FROM mail_log WHERE date = ? AND kind = ? AND family_id = ? AND kid_id = ?').bind(date, kind, familyId, kidId).first()) return 'DUP';
  if ((await sentToday(env, date)) + rcpt <= TOTAL_DAILY) return 'FAMILY_LIMIT';
  await setSetting(env, 'mail_limit_date', date); // 관리자 화면에 "오늘 발송 한도에 닿았습니다"를 보여 준다
  return 'LIMIT';
}

export async function sentToday(env, date) {
  return env.DB.prepare('SELECT COALESCE(SUM(rcpt), 0) AS n FROM mail_log WHERE date = ?').bind(date).first('n');
}

// 자리를 잡고 보낸다. 실패하면 자리를 비워 다음에 다시 보낼 수 있게 한다.
async function send(env, slot, relay, to, mail, now, fetchImpl) {
  if (!relay.url || !relay.key) return { sent: false, reason: 'NO_RELAY' };
  const refused = await claimSlot(env, { ...slot, rcpt: to.length }, now);
  if (refused) return { sent: false, reason: refused };
  const result = await deliver(relay, { to, subject: mail.subject, text: mail.text }, fetchImpl);
  if (result.ok) return { sent: true };
  await env.DB.prepare('DELETE FROM mail_log WHERE date = ? AND kind = ? AND family_id = ? AND kid_id = ?')
    .bind(slot.date, slot.kind, slot.familyId, slot.kidId).run();
  return { sent: false, reason: result.reason, notSent: !!result.notSent };
}

// 한 가정에 메일을 보낸다. 받는 사람은 언제나 그 가정이 넣어 둔 주소뿐이다.
// setup 은 이미 읽어 둔 설정이 있을 때만 넣는다(정시 작업). fetchImpl 의 env.__fetch 는 시험에서만 넣는다.
export async function sendOnce(env, { date, kind, familyId, kidId, setup = null }, mail, now, fetchImpl = env.__fetch || fetch) {
  if (!Object.hasOwn(SWITCH_OF, kind)) return { sent: false, reason: 'BAD_KIND' };
  const { family, relay } = setup || await mailSetup(env, familyId);
  const to = recipientsOf(family.mail_to);
  if (to.length === 0) return { sent: false, reason: 'NO_ADDRESS' };
  if (SWITCH_OF[kind] && !family[SWITCH_OF[kind]]) return { sent: false, reason: 'OFF' };
  // 시험 메일은 중복 검사에 걸리지 않도록 매번 다른 번호로 적는다(하루 한도에는 들어간다).
  return send(env, { date, kind, familyId, kidId: kind === 'test' ? -1 - Math.floor(Math.random() * 1e15) : kidId }, relay, to, mail, now, fetchImpl);
}

// 관리자에게 보낸다. slot 이 같으면 하루에 한 번만 간다(새 신청 알림은 시각을 넣어 한 시간에 한 통).
export async function sendAdmin(env, { date, kind, slot, app }, mail, now, fetchImpl = env.__fetch || fetch) {
  if (!app.admin_mail) return { sent: false, reason: 'NO_ADDRESS' };
  return send(env, { date, kind, familyId: 0, kidId: slot }, relayOf(app), [app.admin_mail], mail, now, fetchImpl);
}
