import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { runHourly } from '../src/cron.js';
import { makeEnv, call, setupParent, signupKid, kidIdOf, addTask } from './helpers/env.mjs';

// 한국 시간 2026-12-28(월)의 시각. 한국은 UTC보다 9시간 빠르다.
const at = (hour, day = 28) => new Date(Date.UTC(2026, 11, day, hour - 9, 0, 0));
const MORNING = at(10);
const RELAY = { mailTo: ['parent@test.invalid'], relayUrl: 'https://script.google.com/macros/s/TEST/exec', relayKey: 'k'.repeat(40) };

async function home({ relay = true, kids = ['garam'] } = {}) {
  const env = makeEnv();
  const parent = await setupParent(env);
  const P = (method, path, body, now = MORNING) => call(env, method, path, { cookie: parent, body, now });
  if (relay) assert.equal((await P('PUT', '/api/parent/settings', RELAY)).status, 200);
  const sent = [];
  env.__fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{"ok":true}'); };
  const names = { garam: '가람', narae: '나래' };
  const kid = {};
  for (const loginId of kids) {
    const cookie = await signupKid(env, { loginId, name: names[loginId] });
    const id = await kidIdOf(env, loginId);
    const K = (method, path, body, now = MORNING) => call(env, method, path, { cookie, body, now });
    const doAll = async (now = MORNING, only = Infinity) => {
      const t = await (await K('GET', '/api/kid/today', undefined, now)).json();
      for (const item of t.items.slice(0, only)) await K('POST', `/api/kid/items/${item.id}/done`, { date: t.date, note: '재미있었다' }, now);
      return t;
    };
    kid[loginId] = { id, K, doAll };
  }
  const subjects = () => sent.map((m) => m.subject);
  return { env, P, sent, subjects, kid };
}

test('알리기를 누르면 완료 메일이 한 번 가고, 다시 풀었다가 또 알려도 그날은 다시 가지 않는다', async () => {
  const { env, P, sent, kid } = await home();
  const { id, K, doAll } = kid.garam;
  await addTask(env, id, { title: '일기 쓰기' });
  await addTask(env, id, { title: '독서', proof: 'note' });
  const t = await doAll();
  assert.equal(sent.length, 0, '도장만으로는 메일이 가지 않는다');
  assert.equal((await K('POST', '/api/kid/report', { date: t.date })).status, 200);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /가람/);
  for (const part of ['일기 쓰기', '독서', '재미있었다', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  assert.deepEqual(sent[0].to, ['parent@test.invalid']);
  await K('POST', '/api/kid/report', { date: t.date }); // 두 번 눌러도
  assert.equal(sent.length, 1);
  await P('POST', '/api/parent/days/reopen', { kid: id, date: t.date });
  assert.equal((await K('POST', '/api/kid/report', { date: t.date })).status, 200);
  assert.equal(sent.length, 1);
});

test('19시에만 저녁 요약이 가고, 과제가 없는 아이는 요약에서 빠지며, 모두 없으면 보내지 않는다', async () => {
  const { env, sent, kid } = await home({ kids: ['garam', 'narae'] });
  await runHourly(env, at(19));
  assert.equal(sent.length, 0, '과제가 모두 없으면 보내지 않는다');

  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  await addTask(env, kid.garam.id, { title: '수학 문제집' });
  await runHourly(env, at(10, 29)); // 아이가 앱을 열지 않아도 오늘 기록이 만들어진다
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM day_items WHERE date = '2026-12-29'").first('n'), 2);
  await kid.garam.doAll(at(11, 29), 1);
  for (const hour of [18, 20]) await runHourly(env, at(hour, 29));
  assert.equal(sent.length, 0);
  await runHourly(env, at(19, 29));
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /저녁/);
  for (const part of ['가람', '1/2', '수학 문제집', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  assert.ok(!sent[0].text.includes('나래'), '과제가 없는 아이는 빠진다');
  await runHourly(env, at(19, 29)); // 같은 시각에 두 번 돌아도 한 번만
  assert.equal(sent.length, 1);
});

test('14시에 도장이 하나도 없는 아이가 있으면 경고가 가고, 하나라도 찍었으면 가지 않는다', async () => {
  const { env, sent, kid } = await home({ kids: ['garam', 'narae'] });
  for (const k of [kid.garam, kid.narae]) { await addTask(env, k.id, { title: '일기 쓰기' }); await addTask(env, k.id, { title: '독서' }); }
  await kid.narae.doAll(at(11), 1);
  await runHourly(env, at(13));
  assert.equal(sent.length, 0);
  await runHourly(env, at(14));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('가람'));
  assert.ok(!sent[0].text.includes('나래'), '하나라도 찍은 아이는 빠진다');
  // 다음 날 둘 다 시작했으면 가지 않는다.
  await kid.garam.doAll(at(9, 29), 1); await kid.narae.doAll(at(9, 29), 1);
  await runHourly(env, at(14, 29));
  assert.equal(sent.length, 1);
});

test('방학 기간 밖에는 어떤 정시 메일도 가지 않는다', async () => {
  const { env, P, sent, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  await P('PUT', '/api/parent/settings', { vacationStart: '2027-01-04', vacationEnd: '2027-02-26' });
  for (const hour of [14, 19]) await runHourly(env, at(hour));
  assert.equal(sent.length, 0);
  await runHourly(env, new Date(Date.UTC(2027, 0, 4, 5, 0, 0))); // 방학 첫날 14시
  assert.equal(sent.length, 1);
});

test('설정에서 끈 메일은 가지 않는다 / 시각을 20으로 바꾸면 20시에 간다', async () => {
  const { env, P, sent, subjects, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  await P('PUT', '/api/parent/settings', { mailNotstarted: false, eveningHour: 20 });
  for (const hour of [14, 19]) await runHourly(env, at(hour));
  assert.equal(sent.length, 0);
  await runHourly(env, at(20));
  assert.equal(sent.length, 1);
  assert.match(subjects()[0], /저녁/);
  // 완료 메일을 끄면 알리기를 눌러도 가지 않는다.
  await P('PUT', '/api/parent/settings', { mailDone: false });
  const t = await kid.garam.doAll(at(21));
  assert.equal((await kid.garam.K('POST', '/api/kid/report', { date: t.date }, at(21))).status, 200);
  assert.equal(sent.length, 1);
});

test('발송 창구가 실패해도 알리기는 성공하고, 실패한 메일은 mail_log에 남지 않는다', async () => {
  const { env, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  for (const broken of [async () => new Response('x', { status: 500 }), async () => { throw new Error('network'); }]) {
    env.__fetch = broken;
    const t = await kid.garam.doAll();
    const res = await kid.garam.K('POST', '/api/kid/report', { date: t.date });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).reported, true);
    assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM mail_log').first('n'), 0);
  }
  await runHourly(env, at(19)); // 정시 실행도 창구 실패로 멈추지 않는다
});

test('발송 창구를 설정하지 않았으면 아무 메일도 보내지 않고 정상 동작한다', async () => {
  const { env, sent, kid } = await home({ relay: false });
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  const t = await kid.garam.doAll();
  assert.equal((await kid.garam.K('POST', '/api/kid/report', { date: t.date })).status, 200);
  for (const hour of [14, 19]) await runHourly(env, at(hour, 29));
  assert.equal(sent.length, 0);
});

test('학년을 넣으면 커리큘럼 안내 메일이 한 번 간다', async () => {
  const { sent, kid } = await home();
  assert.equal((await kid.garam.K('POST', '/api/kid/grade', { grade: 5 })).status, 200);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /가람/);
  for (const part of ['5학년', '만점왕 국어 5-2', '만점왕 수학 5-2', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  await kid.garam.K('POST', '/api/kid/grade', { grade: 3 }); // 거절되는 두 번째 요청
  assert.equal(sent.length, 1);
});

test('부모가 시험 메일을 보낼 수 있다. 설정 전에는 이유를 알려 준다', async () => {
  const { P, sent, kid } = await home({ relay: false });
  const before = await P('POST', '/api/parent/mail/test', {});
  assert.equal(before.status, 200);
  assert.deepEqual(await before.json(), { sent: false, reason: 'NO_SETUP' });
  await P('PUT', '/api/parent/settings', RELAY);
  for (let i = 0; i < 2; i += 1) assert.deepEqual(await (await P('POST', '/api/parent/mail/test', {})).json(), { sent: true });
  assert.equal(sent.length, 2);
  assert.ok(sent[0].text.includes('https://test.local/parent/'));
  assert.equal((await kid.garam.K('POST', '/api/parent/mail/test', {})).status, 401);
});

test('예약 실행이 정시 작업을 부른다', async () => {
  const { env, sent, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  const waits = [];
  await worker.scheduled({ scheduledTime: at(14).getTime() }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('가람'));
  // 정시 작업이 마지막으로 끝난 시각을 적어 둔다(배포 뒤 예약 실행이 도는지 확인하는 데 쓴다).
  assert.equal(await env.DB.prepare("SELECT value FROM settings WHERE key = 'cron_last_run'").first('value'), at(14).toISOString());
});
