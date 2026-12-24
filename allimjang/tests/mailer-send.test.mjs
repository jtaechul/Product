import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliver } from '../src/mailer.js';

const relay = { url: 'https://script.google.com/macros/s/TEST/exec', key: 'k-test' };
const mail = { to: ['parent@test.invalid'], subject: '제목', text: '본문' };
const reply = (body, status = 200) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('발송 창구에 열쇠와 메일을 JSON으로 한 번 보낸다', async () => {
  const calls = [];
  const r = await deliver(relay, mail, async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}'); });
  assert.deepEqual(r, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, relay.url);
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { key: 'k-test', to: mail.to, subject: '제목', text: '본문' });
});

test('창구가 실패를 답하거나 오류가 나도 throw 하지 않고 ok:false를 돌려준다', async () => {
  assert.equal((await deliver(relay, mail, reply({ ok: false }))).ok, false);
  assert.equal((await deliver(relay, mail, reply('server error', 500))).ok, false);
  assert.equal((await deliver(relay, mail, reply('<html>login</html>'))).ok, false);
  assert.equal((await deliver(relay, mail, async () => { throw new Error('network'); })).ok, false);
});

test('구글 앱스 스크립트 주소가 아니면 호출하지 않는다', async () => {
  let called = 0;
  const f = async () => { called++; return new Response('{"ok":true}'); };
  for (const url of ['http://script.google.com/macros/s/X/exec', 'https://evil.example/macros', 'https://script.google.com.evil.example/x', '', undefined]) {
    assert.deepEqual(await deliver({ url, key: 'k' }, mail, f), { ok: false, reason: 'BAD_RELAY' });
  }
  assert.equal(called, 0);
});

test('받는 사람이 없으면 보내지 않는다', async () => {
  let called = 0;
  const r = await deliver(relay, { ...mail, to: [] }, async () => { called++; return new Response('{"ok":true}'); });
  assert.equal(r.ok, false);
  assert.equal(called, 0);
});
