import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { runSchedule, FAMILIES_PER_RUN } from '../src/cron.js';
import { ensureSchema } from '../src/schema.js';
import { makeEnv, call, setupParent, setupAdmin, signupKid, kidIdOf, addTask, connectGmail, watchGmail } from './helpers/env.mjs';

// 한국 시간 2026-12-28(월)의 시각. 한국은 UTC보다 9시간 빠르다.
const at = (hour, day = 28) => new Date(Date.UTC(2026, 11, day, hour - 9, 0, 0));
const MORNING = at(10);
const MAIL = { mailTo: ['parent@test.invalid'] };

async function home({ gmail = true, kids = ['garam'] } = {}) {
  const env = makeEnv();
  const parent = await setupParent(env);
  const P = (method, path, body, now = MORNING) => call(env, method, path, { cookie: parent, body, now });
  const sent = gmail ? await connectGmail(env) : watchGmail(env);
  if (gmail) assert.equal((await P('PUT', '/api/parent/settings', MAIL)).status, 200);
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
  for (const part of ['과제 2개를 모두', '연속 도장 1일', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  for (const part of ['일기 쓰기', '독서', '재미있었다']) assert.ok(!sent[0].text.includes(part), `${part} 은 부모 화면에서만 본다`);
  assert.deepEqual(sent[0].to, ['parent@test.invalid']);
  await K('POST', '/api/kid/report', { date: t.date }); // 두 번 눌러도
  assert.equal(sent.length, 1);
  await P('POST', '/api/parent/days/reopen', { kid: id, date: t.date });
  assert.equal((await K('POST', '/api/kid/report', { date: t.date })).status, 200);
  assert.equal(sent.length, 1);
});

test('19시에만 저녁 요약이 가고, 과제가 없는 아이는 요약에서 빠지며, 모두 없으면 보내지 않는다', async () => {
  const { env, sent, kid } = await home({ kids: ['garam', 'narae'] });
  await runSchedule(env, at(19));
  assert.equal(sent.length, 0, '과제가 모두 없으면 보내지 않는다');

  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  await addTask(env, kid.garam.id, { title: '수학 문제집' });
  await runSchedule(env, at(10, 29)); // 아이가 앱을 열지 않아도 오늘 기록이 만들어진다
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM day_items WHERE date = '2026-12-29'").first('n'), 2);
  await kid.garam.doAll(at(11, 29), 1);
  for (const hour of [18, 20]) await runSchedule(env, at(hour, 29));
  assert.equal(sent.length, 0);
  await runSchedule(env, at(19, 29));
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /저녁/);
  for (const part of ['가람: 2개 중 1개 완료 (1개 남음)', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  assert.ok(!sent[0].text.includes('수학 문제집'), '과제 이름은 메일에 적지 않는다');
  assert.ok(!sent[0].text.includes('나래'), '과제가 없는 아이는 빠진다');
  await runSchedule(env, at(19, 29)); // 같은 시각에 두 번 돌아도 한 번만
  assert.equal(sent.length, 1);
});

test('14시에 도장이 하나도 없는 아이가 있으면 경고가 가고, 하나라도 찍었으면 가지 않는다', async () => {
  const { env, sent, kid } = await home({ kids: ['garam', 'narae'] });
  for (const k of [kid.garam, kid.narae]) { await addTask(env, k.id, { title: '일기 쓰기' }); await addTask(env, k.id, { title: '독서' }); }
  await kid.narae.doAll(at(11), 1);
  await runSchedule(env, at(13));
  assert.equal(sent.length, 0);
  await runSchedule(env, at(14));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('가람'));
  assert.ok(!sent[0].text.includes('나래'), '하나라도 찍은 아이는 빠진다');
  // 다음 날 둘 다 시작했으면 가지 않는다.
  await kid.garam.doAll(at(9, 29), 1); await kid.narae.doAll(at(9, 29), 1);
  await runSchedule(env, at(14, 29));
  assert.equal(sent.length, 1);
});

test('방학 기간 밖에는 어떤 정시 메일도 가지 않는다', async () => {
  const { env, P, sent, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  await P('PUT', '/api/parent/settings', { vacationStart: '2027-01-04', vacationEnd: '2027-02-26' });
  for (const hour of [14, 19]) await runSchedule(env, at(hour));
  assert.equal(sent.length, 0);
  await runSchedule(env, new Date(Date.UTC(2027, 0, 4, 5, 0, 0))); // 방학 첫날 14시
  assert.equal(sent.length, 1);
});

test('설정에서 끈 메일은 가지 않는다 / 시각을 20으로 바꾸면 20시에 간다', async () => {
  const { env, P, sent, subjects, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  await P('PUT', '/api/parent/settings', { mailNotstarted: false, eveningHour: 20 });
  for (const hour of [14, 19]) await runSchedule(env, at(hour));
  assert.equal(sent.length, 0);
  await runSchedule(env, at(20));
  assert.equal(sent.length, 1);
  assert.match(subjects()[0], /저녁/);
  // 완료 메일을 끄면 알리기를 눌러도 가지 않는다.
  await P('PUT', '/api/parent/settings', { mailDone: false });
  const t = await kid.garam.doAll(at(21));
  assert.equal((await kid.garam.K('POST', '/api/kid/report', { date: t.date }, at(21))).status, 200);
  assert.equal(sent.length, 1);
});

test('지메일이 받지 않아도 알리기는 성공하고, 실패한 메일은 mail_log에 남지 않는다', async () => {
  const { env, kid } = await home();
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  for (const broken of ['refuse', 'down']) {
    watchGmail(env, broken);
    const t = await kid.garam.doAll();
    const res = await kid.garam.K('POST', '/api/kid/report', { date: t.date });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).reported, true);
    assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM mail_log').first('n'), 0);
  }
  await runSchedule(env, at(19)); // 정시 실행도 메일 실패로 멈추지 않는다
});

test('지메일을 연결하지 않았으면 아무 메일도 보내지 않고 정상 동작한다', async () => {
  const { env, sent, kid } = await home({ gmail: false });
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  const t = await kid.garam.doAll();
  assert.equal((await kid.garam.K('POST', '/api/kid/report', { date: t.date })).status, 200);
  for (const hour of [14, 19]) await runSchedule(env, at(hour, 29));
  assert.equal(sent.length, 0);
});

test('학년을 넣으면 커리큘럼 안내 메일이 한 번 간다', async () => {
  const { sent, kid } = await home();
  assert.equal((await kid.garam.K('POST', '/api/kid/grade', { grade: 5 })).status, 200);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /가람/);
  for (const part of ['5학년으로', '6학년 1학기', '만점왕 국어 6-1', '만점왕 수학 6-1', 'https://test.local/parent/']) assert.ok(sent[0].text.includes(part), part);
  await kid.garam.K('POST', '/api/kid/grade', { grade: 3 }); // 거절되는 두 번째 요청
  assert.equal(sent.length, 1);
});

test('부모가 시험 메일을 보낼 수 있다. 설정 전에는 이유를 알려 준다', async () => {
  const { env, P, kid } = await home({ gmail: false });
  const before = await P('POST', '/api/parent/mail/test', {});
  assert.equal(before.status, 200);
  assert.deepEqual(await before.json(), { sent: false, reason: 'NO_ADDRESS' });
  await P('PUT', '/api/parent/settings', MAIL);
  assert.deepEqual(await (await P('POST', '/api/parent/mail/test', {})).json(), { sent: false, reason: 'NO_MAILBOX' });
  const sent = await connectGmail(env);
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

// ----- 여러 가정 -----
// 가정 n곳, 가정마다 아이 k명, 아이마다 과제 하나. 데이터베이스에 바로 넣는다.
async function town(n, k = 2, { hour = 19 } = {}) {
  const env = makeEnv(); await ensureSchema(env); const sent = await connectGmail(env);
  const now = '2026-12-01T00:00:00.000Z';
  for (let f = 1; f <= n; f += 1) {
    await env.DB.prepare("INSERT INTO families (id, name, status, mail_to, evening_hour, created_at) VALUES (?, ?, 'active', ?, ?, ?)")
      .bind(f, `가정${f}`, JSON.stringify([`family${f}@test.invalid`]), hour, now).run();
    for (let i = 1; i <= k; i += 1) {
      const id = f * 100 + i;
      await env.DB.prepare("INSERT INTO kids (id, family_id, login_id, name, pw, grade, created_at) VALUES (?, ?, ?, ?, 'x', 3, ?)").bind(id, f, `kid${id}`, `아이${id}`, now).run();
      await addTask(env, id, { title: '독서' });
    }
  }
  return { env, sent };
}
// 데이터베이스 요청 수를 센다(batch 는 문장이 몇 개든 한 번).
function countRequests(env) {
  const count = { db: 0 };
  const proto = Object.getPrototypeOf(env.DB.prepare('SELECT 1'));
  const original = { first: proto.first, all: proto.all, run: proto.run, batch: env.DB.batch };
  for (const name of ['first', 'all', 'run']) proto[name] = function counted(...a) { count.db += 1; return original[name].apply(this, a); };
  env.DB.batch = (list) => { count.db += 1; return original.batch.call(env.DB, list); };
  count.stop = () => { for (const name of ['first', 'all', 'run']) proto[name] = original[name]; delete env.DB.batch; };
  return count;
}
const after = (date, minutes) => new Date(date.getTime() + minutes * 60000);

test('가정 20곳·아이 40명: 저녁 요약이 30분 안에 모두 나가고, 한 번 실행은 요청 50번을 넘지 않는다', async () => {
  const { env, sent } = await town(20);
  const count = countRequests(env);
  try {
    for (let run = 0; run < 3; run += 1) {
      count.db = 0; const before = sent.length;
      await runSchedule(env, after(at(19), run * 10));
      const mails = sent.length - before;
      assert.ok(count.db <= 50, `데이터베이스 요청 ${count.db}번`);
      assert.ok(mails <= 50, `바깥 연결 ${mails}번`);
    }
    assert.equal(sent.length, 20);
    // 가정마다 한 통씩, 그 가정의 아이만 적혀 있다.
    for (const m of sent) {
      const f = Number(/family(\d+)@/.exec(m.to[0])[1]);
      const kids = [...m.text.matchAll(/아이(\d+)/g)].map((x) => Math.floor(Number(x[1]) / 100));
      assert.deepEqual(kids, [f, f]);
    }
    count.db = 0;
    await runSchedule(env, after(at(19), 30)); // 할 일이 없으면 거의 아무것도 하지 않는다
    assert.equal(sent.length, 20);
    assert.ok(count.db <= 4, `쉬는 실행 ${count.db}번`);
  } finally { count.stop(); }
});

test('자정이 지나면 모든 가정의 오늘 기록이 나눠서 열린다', async () => {
  const { env } = await town(20, 1);
  const opened = () => env.DB.prepare("SELECT COUNT(*) AS n FROM days WHERE date = '2026-12-29'").first('n');
  await runSchedule(env, at(0, 29));
  assert.equal(await opened(), FAMILIES_PER_RUN);
  for (let i = 1; i < 3; i += 1) await runSchedule(env, after(at(0, 29), i * 10));
  assert.equal(await opened(), 20);
});

test('멈추거나 승인을 기다리는 가정에는 기록도 메일도 만들지 않는다', async () => {
  const { env, sent } = await town(3, 1);
  await env.DB.exec("UPDATE families SET status = 'paused' WHERE id = 2");
  await env.DB.exec(`UPDATE families SET status = 'pending', created_at = '${at(10).toISOString()}' WHERE id = 3`);
  await runSchedule(env, at(19));
  assert.deepEqual(sent.map((m) => m.to[0]), ['family1@test.invalid']);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM days').first('n'), 1);
});

test('한 가정의 발송이 실패해도 다른 가정의 메일은 간다', async () => {
  const { env } = await town(3, 1);
  const got = watchGmail(env, (n) => (n === 1 ? 'down' : ''));
  await runSchedule(env, at(19));
  assert.deepEqual(got.map((m) => m.to[0]), ['family2@test.invalid', 'family3@test.invalid']);
});

test('지메일이 받지 않았으면 10분 뒤에 다시 보내고, 보냈는지 알 수 없으면 두 번 보내지 않는다', async () => {
  const cases = [
    ['연결이 되지 않음', 'down', 2],
    ['잠시 거절', 'busy', 2],
    ['편지는 넘겼는데 답을 못 받음', 'cut', 1],
    ['암호를 받아 주지 않음(그날은 그만둔다)', 'login', 1],
  ];
  for (const [name, mode, want] of cases) {
    const { env } = await town(1, 1);
    watchGmail(env, (n) => (n === 1 ? mode : ''));
    for (let run = 0; run < 4; run += 1) await runSchedule(env, after(at(19), run * 10));
    assert.equal(env.__connect.calls.length, want, name);
  }
});

test('구글이 암호를 받아 주지 않으면 한 번만 두드리고 그날은 멈춘다. 관리자와 부모 화면에 알리고, 다음 날 되면 저절로 풀린다', async () => {
  const { env } = await town(3, 1);
  watchGmail(env, 'login');
  for (let run = 0; run < 3; run += 1) await runSchedule(env, after(at(19), run * 10));
  assert.equal(env.__connect.calls.length, 1);
  const admin = await setupAdmin(env);
  const settings = async () => (await call(env, 'GET', '/api/admin/settings', { cookie: admin, now: at(20) })).json();
  assert.deepEqual([(await settings()).mailOn, (await settings()).mailBroken], [true, true]);
  const sent = watchGmail(env);
  await runSchedule(env, at(19, 29));
  assert.equal(sent.length, 3);
  assert.equal((await settings()).mailBroken, false);
});

test('하루 발송 한도에 닿은 날에도, 메일과 치울 것이 몰려도 한 번 실행은 요청 50번을 넘지 않는다', async () => {
  const day = (n) => new Date(at(19).getTime() - n * 86400000).toISOString();
  // [이름, 미리 적어 둘 발송 기록]: 앱 전체 한도, 가정마다의 한도
  for (const [name, log] of [['전체 한도', () => [[99, 90]]], ['가정별 한도', (n) => Array.from({ length: n }, (_, i) => [i + 1, 8])]]) {
    const { env, sent } = await town(name === '전체 한도' ? 12 : 11);
    await env.DB.exec('UPDATE families SET notstarted_hour = 19');
    for (const [f, rcpt] of log(11)) await env.DB.prepare("INSERT INTO mail_log (date, kind, family_id, kid_id, rcpt, sent_at) VALUES ('2026-12-28', 'done', ?, 1, ?, ?)").bind(f, rcpt, day(0)).run();
    for (let id = 51; id <= 60; id += 1) await env.DB.prepare("INSERT INTO families (id, name, status, created_at) VALUES (?, '신청', 'pending', ?)").bind(id, day(8)).run();
    const count = countRequests(env);
    try {
      for (let run = 0; run < 6; run += 1) {
        count.db = 0;
        await runSchedule(env, after(at(19), run * 10));
        assert.ok(count.db <= 48, `${name} ${run + 1}번째 실행: 데이터베이스 요청 ${count.db}번`); // 표 준비와 실행 시각 기록에 2번을 더 쓴다
      }
    } finally { count.stop(); }
    assert.equal(sent.length, 0);
    assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM families WHERE status = 'pending'").first('n'), 0, '몇 번에 나눠서 모두 치운다');
  }
});

test('승인을 기다리거나 거절된 지 7일이 지난 신청은 지운다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  const day = (n) => new Date(at(10).getTime() - n * 86400000).toISOString();
  const put = (id, status, created, decided) => env.DB.batch([
    env.DB.prepare('INSERT INTO families (id, name, status, created_at, decided_at) VALUES (?, ?, ?, ?, ?)').bind(id, `가정${id}`, status, created, decided),
    env.DB.prepare('INSERT INTO parents (family_id, login_id, pw, is_owner, created_at) VALUES (?, ?, ?, 1, ?)').bind(id, `mom${id}`, 'x', created),
  ]);
  await put(1, 'pending', day(8), null); await put(2, 'pending', day(6), null);
  await put(3, 'rejected', day(20), day(8)); await put(4, 'rejected', day(20), day(2));
  await put(5, 'active', day(30), day(29)); await put(6, 'paused', day(30), day(20));
  await runSchedule(env, at(10));
  const ids = async (sql) => (await env.DB.prepare(sql).all()).results.map((r) => r.id);
  assert.deepEqual(await ids('SELECT id FROM families ORDER BY id'), [2, 4, 5, 6]);
  assert.deepEqual(await ids('SELECT family_id AS id FROM parents ORDER BY family_id'), [2, 4, 5, 6]);
});

test('접속 기록은 아무도 로그인하지 않아도 30일이 지나면 지운다', async () => {
  const { env } = await town(1, 1);
  for (const days of [29, 31]) await env.DB.prepare("INSERT INTO auth_events (family_id, at, kind, subject, ip_prefix, device, ok) VALUES (1, ?, 'kid_login', ?, '203.0.113', '안드로이드', 1)")
    .bind(new Date(at(0).getTime() - days * 86400000).toISOString(), `${days}일 전`).run();
  await runSchedule(env, at(0));
  assert.deepEqual((await env.DB.prepare('SELECT subject FROM auth_events').all()).results.map((r) => r.subject), ['29일 전']);
});

test('옮기기 전 자료의 사본은 30일이 지나면 지운다', async () => {
  const env = makeEnv(); await ensureSchema(env);
  await env.DB.exec('CREATE TABLE backup_v1_kids (id INTEGER)');
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('backup_since', ?)").bind(at(10).toISOString()).run();
  const left = () => env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'backup_v1_%'").first('n');
  await runSchedule(env, new Date(at(10).getTime() + 29 * 86400000));
  assert.equal(await left(), 1);
  await runSchedule(env, new Date(at(10).getTime() + 31 * 86400000));
  assert.equal(await left(), 0);
});

test('시작일이 12월 21일로 저장된 가정은 1월 5일로 한 번만 옮기고, 그전에는 과제도 메일도 없다', async () => {
  const { env, P, sent, kid } = await home();
  await P('PUT', '/api/parent/settings', { vacationStart: '2026-12-21', vacationEnd: '2027-03-01' });
  await addTask(env, kid.garam.id, { title: '일기 쓰기' });
  const items = (date) => env.DB.prepare('SELECT COUNT(*) AS n FROM day_items WHERE date = ?').bind(date).first('n');
  await kid.garam.K('GET', '/api/kid/today', undefined, at(9, 29));
  assert.equal(await items('2026-12-29'), 1, '바꾸기 전에는 과제가 있다');

  await runSchedule(env, at(14, 29));
  await runSchedule(env, at(19, 29));
  assert.equal(await items('2026-12-29'), 0, '이미 열어 둔 오늘의 과제도 거둔다');
  assert.equal((await (await P('GET', '/api/parent/settings')).json()).vacationStart, '2027-01-05');
  for (const day of [30, 31, 32, 33, 34, 35]) for (const hour of [14, 19]) await runSchedule(env, at(hour, day)); // 1월 4일까지
  assert.equal(sent.length, 0);

  await runSchedule(env, at(14, 36)); // 1월 5일
  await runSchedule(env, at(19, 36));
  assert.equal(sent.length, 2, '시작하는 날부터는 다시 간다');

  await P('PUT', '/api/parent/settings', { vacationStart: '2026-12-21' }); // 부모가 직접 바꾼 날짜는 다시 건드리지 않는다
  await runSchedule(env, at(20, 36));
  assert.equal((await (await P('GET', '/api/parent/settings')).json()).vacationStart, '2026-12-21');
});

test('다른 시작일을 넣은 가정과 비워 둔 가정은 그대로 둔다', async () => {
  for (const start of ['', '2026-12-28']) {
    const { env, P } = await home();
    await P('PUT', '/api/parent/settings', { vacationStart: start, vacationEnd: '2027-02-26' });
    await runSchedule(env, at(14, 29));
    assert.equal((await (await P('GET', '/api/parent/settings')).json()).vacationStart, start);
  }
});
