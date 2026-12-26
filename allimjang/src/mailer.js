// 메일 문구와 발송. 다른 모듈은 이 파일의 함수만 부른다(발송 수단을 바꿀 때 여기만 고친다).
import { getSettings } from './db.js';

const RELAY_PREFIX = 'https://script.google.com/';
const DAILY_LIMIT = 30;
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
    if (!res.ok) return { ok: false, reason: 'RELAY_HTTP_' + res.status };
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

export function composeDone({ kidName, label, items, parentUrl }) {
  const lines = [`${kidName} 어린이가 ${label} 과제를 모두 끝내고 알렸습니다.`, '', '끝낸 과제'];
  for (const item of items) {
    lines.push(`- ${item.title}`);
    if (item.note) lines.push(`  소감: ${item.note}`);
  }
  lines.push(...closing(parentUrl, '인증 사진과 자세한 기록은 부모 화면에서 볼 수 있습니다.'));
  return { subject: subjectOf(`${kidName} 오늘 과제를 모두 끝냈습니다 (${label})`), text: body(lines) };
}

export function composeEvening({ label, kids, parentUrl }) {
  const lines = [`${label} 저녁 요약입니다.`, ''];
  for (const kid of kids) {
    const all = kid.done >= kid.total;
    lines.push(`${kid.name}: ${kid.done}/${kid.total} 완료${all ? ' (모두 끝냄)' : ''}, 연속 도장 ${kid.streak}일`);
    if (kid.missing.length) lines.push(`  남은 과제: ${kid.missing.join(', ')}`);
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

export function composeTest({ parentUrl }) {
  const lines = ['방학 알림장의 시험 메일입니다. 이 메일이 보이면 메일 알림 설정이 끝난 것입니다.'];
  lines.push(...closing(parentUrl, '부모 화면 주소'));
  return { subject: subjectOf('시험 메일'), text: body(lines) };
}

// ----- 보내는 조건 -----
function recipientsOf(settings) {
  try { const list = JSON.parse(settings.mail_to || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}

// 부모 화면 주소. 정시 실행에는 요청이 없으므로 부모가 로그인할 때 적어 둔 출처를 쓴다.
export function parentUrlOf(origin) {
  return origin ? `${origin}/parent/` : '';
}

// 같은 (날짜, 종류, 아이)의 메일은 한 번만 보낸다. 실패하면 기록을 지워 다음에 다시 보낼 수 있게 한다.
// fetchImpl 의 env.__fetch 는 시험에서만 넣는다.
export async function sendOnce(env, { date, kind, kidId }, mail, now, fetchImpl = env.__fetch || fetch) {
  if (!Object.hasOwn(SWITCH_OF, kind)) return { sent: false, reason: 'BAD_KIND' };
  const settings = await getSettings(env);
  const to = recipientsOf(settings);
  if (to.length === 0 || !settings.relay_url || !settings.relay_key) return { sent: false, reason: 'NO_SETUP' };
  if (SWITCH_OF[kind] && settings[SWITCH_OF[kind]] !== '1') return { sent: false, reason: 'OFF' };
  const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM mail_log WHERE date = ?').bind(date).first('n');
  if (today >= DAILY_LIMIT) return { sent: false, reason: 'LIMIT' };

  // 시험 메일은 중복 검사를 하지 않으므로 매번 다른 번호로 적는다(하루 한도에는 들어간다).
  const logKid = kind === 'test' ? -(today + 1) : kidId;
  const claim = await env.DB.prepare('INSERT OR IGNORE INTO mail_log (date, kind, kid_id, sent_at) VALUES (?, ?, ?, ?)')
    .bind(date, kind, logKid, now.toISOString()).run();
  if (claim.meta.changes !== 1) return { sent: false, reason: 'DUP' };

  const result = await deliver({ url: settings.relay_url, key: settings.relay_key }, { to, subject: mail.subject, text: mail.text }, fetchImpl);
  if (result.ok) return { sent: true };
  await env.DB.prepare('DELETE FROM mail_log WHERE date = ? AND kind = ? AND kid_id = ?').bind(date, kind, logKid).run();
  return { sent: false, reason: result.reason };
}
