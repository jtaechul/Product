// 지메일 보내기 서버를 흉내 낸다. 받은 편지는 풀어서 sent 에 담는다. 실제 구글에는 연결하지 않는다.
export const BOX = { user: ['allimjang-test', 'gmail.com'].join('@'), pass: 'abcdefghijklmnop' };

const fromB64 = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\r\n/g, '')), (c) => c.charCodeAt(0)));
export function readMessage(raw) {
  const [head, ...rest] = raw.split('\r\n\r\n');
  const headers = Object.fromEntries(head.replace(/\r\n /g, ' ').split('\r\n').map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 2)]));
  const words = (t) => t.replace(/(=\?UTF-8\?B\?([^?]*)\?=) ?/g, (_, __, b) => fromB64(b));
  return { headers, subject: words(headers.subject), from: words(headers.from), text: fromB64(rest.join('\r\n\r\n')) };
}

// 연결 하나의 대화. mode: login(암호 거절) · busy(잠시 거절) · refuse(보내는 사람 거절) · cut(편지를 받고 대답 없이 끊음) · mute(아무 대답도 없음)
export function smtpSession({ sent, box = BOX, mode = '' }, write, close) {
  let buffer = ''; let inData = false; let to = [];
  const say = (line) => write(`${line}\r\n`);
  if (mode !== 'mute') say('220 smtp.test ESMTP');
  const line = (text) => {
    if (/^EHLO /.test(text)) { write('250-smtp.test at your service\r\n250-AUTH LOG'); write('IN PLAIN\r\n250 SMTPUTF8\r\n'); return; }
    if (/^AUTH PLAIN /.test(text)) {
      if (mode === 'busy') { say('454 4.7.0 Too many login attempts, please try again later.'); return; }
      say(mode !== 'login' && fromB64(text.slice(11)) === `\0${box.user}\0${box.pass}` ? '235 2.7.0 Accepted' : '535-5.7.8 Username and Password not accepted.\r\n535 5.7.8  BadCredentials');
    } else if (/^MAIL FROM:/.test(text)) say(mode === 'refuse' || text !== `MAIL FROM:<${box.user}>` ? '550 5.4.5 Daily user sending limit exceeded.' : '250 2.1.0 OK');
    else if (/^RCPT TO:<gone@/.test(text)) say('553 5.1.3 The recipient address is not a valid address.');
    else if (/^RCPT TO:<.+>$/.test(text)) { to.push(text.slice(9, -1)); say('250 2.1.5 OK'); }
    else if (text === 'DATA') { inData = true; say('354 Go ahead'); }
    else if (text === 'QUIT') { say('221 2.0.0 closing connection'); close(); }
    else say('502 5.5.1 Unrecognized command.');
  };
  return (chunk) => {
    if (mode === 'mute') return;
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n');
      if (end < 0) return;
      const text = buffer.slice(0, end);
      buffer = buffer.slice(end + (inData ? 5 : 2));
      if (!inData) { line(text); continue; }
      inData = false;
      const m = readMessage(text);
      sent.push({ to, subject: m.subject, text: m.text });
      to = [];
      if (mode === 'cut') { close(); return; }
      say('250 2.0.0 OK');
    }
  };
}

// 워커의 connect() 자리에 넣는다. mode 는 글자이거나, 몇 번째 연결인지(1부터)를 받아 글자를 돌려주는 함수. down 은 연결 자체가 안 된다.
export function fakeGmail({ sent = [], box, mode = '' } = {}) {
  const connect = (address, options) => {
    connect.calls.push({ address, options });
    const now = typeof mode === 'function' ? mode(connect.calls.length) : mode;
    if (now === 'down') throw new Error('proxy request failed, cannot connect to the specified address');
    const enc = new TextEncoder(); const dec = new TextDecoder();
    let out; let over = false;
    const end = () => { if (!over) { over = true; out.close(); } };
    const readable = new ReadableStream({ start(c) { out = c; }, cancel() { over = true; } });
    const feed = smtpSession({ sent, box, mode: now }, (t) => { if (!over) out.enqueue(enc.encode(t)); }, end);
    const writable = new WritableStream({ write(c) { feed(dec.decode(c, { stream: true })); } });
    return { readable, writable, close: async () => end() };
  };
  connect.calls = []; connect.sent = sent;
  return connect;
}
