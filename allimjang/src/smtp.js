// 관리자의 지메일로 메일을 보낸다. 지메일 서버에 암호화된 연결로 직접 붙어 편지를 건넨다(중간에 다른 서비스를 거치지 않는다).
const SERVER = { hostname: 'smtp.gmail.com', port: 465 };
const WAIT_MS = 20000; // 한 통에 이보다 오래 기다리지 않는다
export const ADDRESS = /^[!#-&(-+\--9=?A-Z^-~]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/; // 영어 글자·숫자와 흔한 기호만(다른 명령을 끼워 넣을 수 없게)

const utf8 = new TextEncoder();
const base64 = (text) => btoa(String.fromCharCode(...utf8.encode(text)));

// 한글을 머리글에 넣는 방법: 한 줄 길이를 넘지 않게 잘라 감싼다. 글자 가운데서 자르지 않는다.
function headerWords(text) {
  const parts = [''];
  for (const letter of text) {
    if (utf8.encode(parts.at(-1) + letter).length > 42) parts.push('');
    parts[parts.length - 1] += letter;
  }
  return parts.map((p) => `=?UTF-8?B?${base64(p)}?=`).join('\r\n ');
}

// 보낸 사람 이름은 붙여 쓴다. 띄어 쓰면 아이폰 메일이 이름과 성으로 보고 순서를 뒤집어 보여 준다.
export function composeMessage({ from, to, subject, text }, now) {
  return [
    `From: ${headerWords('방학알림장')}\r\n <${from}>`,
    `To: ${to.join(',\r\n ')}`,
    `Subject: ${headerWords(subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@gmail.com>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(text.replace(/\r?\n/g, '\r\n')).replace(/.{76}(?=.)/g, '$&\r\n'),
  ].join('\r\n');
}

// 서버가 분명히 거절했다(편지는 나가지 않았다).
class Refused extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

async function talk(line, { user, pass }, mail, now) {
  const reader = line.socket.readable.getReader();
  const writer = line.socket.writable.getWriter();
  const decoder = new TextDecoder();
  let heard = '';
  // 대답은 여러 줄일 수 있다. 번호 뒤가 빈칸인 줄이 마지막 줄이다.
  const answer = async () => {
    for (;;) {
      const end = heard.match(/^(?:\d{3}-.*\r\n)*(\d)\d\d(?: .*)?\r\n/);
      if (end) { heard = heard.slice(end[0].length); return end[1]; }
      const { value, done } = await reader.read();
      if (done) throw new Error('closed');
      heard += decoder.decode(value, { stream: true });
    }
  };
  const say = async (text) => { await writer.write(utf8.encode(`${text}\r\n`)); return answer(); };
  const need = (got, want, reason = 'MAIL_REFUSED') => { if (got !== want) throw new Refused(reason); };

  need(await answer(), '2');
  need(await say('EHLO [127.0.0.1]'), '2');
  const login = await say(`AUTH PLAIN ${base64(`\0${user}\0${pass}`)}`);
  need(login, '2', login === '5' ? 'BAD_LOGIN' : 'MAIL_REFUSED');
  need(await say(`MAIL FROM:<${user}>`), '2');
  let accepted = 0; // 한 주소가 거절돼도 나머지에게는 보낸다
  for (const to of mail.to) if (await say(`RCPT TO:<${to}>`) === '2') accepted += 1;
  if (accepted === 0) throw new Refused('MAIL_REFUSED');
  need(await say('DATA'), '3');
  line.handed = true; // 여기부터 대답을 못 들으면 나갔는지 알 수 없다
  need(await say(`${composeMessage({ ...mail, from: user }, now)}\r\n.`), '2');
  writer.write(utf8.encode('QUIT\r\n')).catch(() => {});
}

// 한 통을 보낸다. 실패해도 throw 하지 않는다. notSent 가 참이면 나가지 않은 것이 분명해 나중에 다시 보내도 된다.
// 까닭: BAD_LOGIN(구글이 암호를 받지 않음) · MAIL_REFUSED(구글이 거절) · MAIL_UNREACHABLE(연결이 끊김) · BAD_ADDRESS
export async function sendGmail(box, mail, now, connect) {
  if (mail.to.length === 0 || ![box.user, ...mail.to].every((a) => ADDRESS.test(a))) return { ok: false, reason: 'BAD_ADDRESS', notSent: true };
  const line = { socket: null, handed: false };
  const work = (async () => {
    const open = connect || (await import('cloudflare:sockets')).connect;
    line.socket = open(SERVER, { secureTransport: 'on', allowHalfOpen: false });
    for (const p of [line.socket.opened, line.socket.closed]) if (p) p.catch(() => {}); // 끊긴 까닭은 아래에서 한 번만 다룬다
    await talk(line, box, mail, now);
  })();
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), WAIT_MS); });
  try {
    await Promise.race([work, late]);
    return { ok: true };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.reason, notSent: true };
    return { ok: false, reason: 'MAIL_UNREACHABLE', notSent: !line.handed };
  } finally {
    clearTimeout(timer);
    work.catch(() => {});
    if (line.socket) line.socket.close().catch(() => {});
  }
}
