// 메일 발송. 다른 모듈은 이 파일의 함수만 부른다(발송 수단을 바꿀 때 여기만 고친다).

const RELAY_PREFIX = 'https://script.google.com/';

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
