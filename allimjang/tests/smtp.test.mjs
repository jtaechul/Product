// 관리자의 지메일로 보내기: 서버와의 대화, 편지의 모양, 실패했을 때 다시 보내도 되는지.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendGmail, composeMessage } from '../src/smtp.js';
import { BOX, fakeGmail, readMessage } from './helpers/smtp.mjs';

const NOW = new Date('2026-12-28T10:00:00Z');
const MAIL = { to: ['mom@test.invalid', 'dad@test.invalid'], subject: '[방학 알림장] 가람 오늘 과제를 모두 끝냈습니다 (12월 28일 월요일)', text: '첫 줄입니다.\n\n.\n마지막 줄입니다.' };

test('지메일 서버에 암호화된 연결로 한 번 붙어 받는 사람 모두에게 한 통을 보낸다', async () => {
  const connect = fakeGmail();
  assert.deepEqual(await sendGmail(BOX, MAIL, NOW, connect), { ok: true });
  assert.equal(connect.calls.length, 1);
  assert.deepEqual(connect.calls[0].address, { hostname: 'smtp.gmail.com', port: 465 });
  assert.equal(connect.calls[0].options.secureTransport, 'on');
  assert.deepEqual(connect.sent, [{ to: MAIL.to, subject: MAIL.subject, text: MAIL.text.replaceAll('\n', '\r\n') }]);
});

test('편지는 옛 메일 규칙을 지킨다: 영어 글자만, 짧은 줄, 보낸 사람 이름과 날짜', () => {
  const raw = composeMessage({ from: BOX.user, ...MAIL }, NOW);
  assert.ok(/^[\x20-\x7e\r\n]*$/.test(raw));
  for (const line of raw.split('\r\n')) assert.ok(line.length <= 78, line);
  assert.ok(!/(^|[^\r])\n/.test(raw), '줄바꿈은 언제나 CRLF');
  const m = readMessage(raw);
  assert.equal(m.subject, MAIL.subject);
  assert.equal(m.from, `방학알림장<${BOX.user}>`); // 띄어 쓰면 아이폰 메일이 이름과 성으로 보고 "알림장방학"으로 뒤집는다
  assert.equal(m.headers.to, 'mom@test.invalid, dad@test.invalid');
  assert.equal(m.headers.date, 'Mon, 28 Dec 2026 10:00:00 +0000');
});

test('주소나 제목에 줄바꿈을 넣어 다른 명령을 끼워 넣을 수 없다', async () => {
  const connect = fakeGmail();
  for (const to of [['a@test.invalid>\r\nRCPT TO:<b@test.invalid'], ['a@test.invalid, b@test.invalid'], ['nope'], []]) {
    const r = await sendGmail(BOX, { ...MAIL, to }, NOW, connect);
    assert.deepEqual(r, { ok: false, reason: 'BAD_ADDRESS', notSent: true });
  }
  assert.equal(connect.calls.length, 0);
  await sendGmail(BOX, { ...MAIL, subject: '제목\r\nBcc: x@test.invalid' }, NOW, connect);
  assert.equal(connect.sent[0].subject, '제목\r\nBcc: x@test.invalid', '제목은 통째로 감싸서 보내므로 머리글이 되지 않는다');
});

test('두 주소 가운데 하나를 지메일이 받지 않아도 나머지에게는 간다. 모두 받지 않으면 보내지 않은 것이다', async () => {
  const connect = fakeGmail();
  assert.deepEqual(await sendGmail(BOX, { ...MAIL, to: ['gone@test.invalid', 'dad@test.invalid'] }, NOW, connect), { ok: true });
  assert.deepEqual(connect.sent[0].to, ['dad@test.invalid']);
  assert.deepEqual(await sendGmail(BOX, { ...MAIL, to: ['gone@test.invalid'] }, NOW, connect), { ok: false, reason: 'MAIL_REFUSED', notSent: true });
  assert.equal(connect.sent.length, 1);
});

test('실패하면 까닭과, 보내지 않은 것이 분명한지를 알려 준다. 던지지 않는다', async () => {
  const cases = [
    ['login', { ok: false, reason: 'BAD_LOGIN', notSent: true }],
    ['busy', { ok: false, reason: 'MAIL_REFUSED', notSent: true }],
    ['refuse', { ok: false, reason: 'MAIL_REFUSED', notSent: true }],
    ['down', { ok: false, reason: 'MAIL_UNREACHABLE', notSent: true }],
    ['cut', { ok: false, reason: 'MAIL_UNREACHABLE', notSent: false }],
  ];
  for (const [mode, want] of cases) assert.deepEqual(await sendGmail(BOX, MAIL, NOW, fakeGmail({ mode })), want, mode);
});

test('서버가 대답하지 않으면 20초만 기다린다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const wait = sendGmail(BOX, MAIL, NOW, fakeGmail({ mode: 'mute' }));
  t.mock.timers.tick(20000);
  assert.deepEqual(await wait, { ok: false, reason: 'MAIL_UNREACHABLE', notSent: true });
});
