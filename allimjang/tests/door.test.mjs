// EBS 문 확인: 강의를 열기 전에 이 기기에서 EBS가 열리는지 미리 알아본다(막힌 접속의 하얀 "Forbidden" 화면을 아이에게 보이지 않으려는 것).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, signupKid, setupParent } from './helpers/env.mjs';
import { runSchedule } from '../src/cron.js';
import { ensureSchema } from '../src/schema.js';
import { knock, hidesAddress, checkDoor, doorkeeper } from '../public/door.js';

const NOW = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'; // 아이패드도 이렇게 적어 보낸다
const GALAXY = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const RELAY = { 아카마이: 36183, '아카마이(두 번째)': 20940, 클라우드플레어: 13335, 패스틀리: 54113 };
const HOME = 4766; // 국내 통신사
const LINK = 'https://primary.ebs.co.kr/course/view?courseId=100006190';

const net = async (env, ua, asn) => {
  const res = await call(env, 'GET', '/api/net', { headers: { 'User-Agent': ua }, cf: asn === undefined ? undefined : { asn }, now: NOW });
  assert.equal(res.status, 200);
  return (await res.json()).hidden;
};

test('애플 기기가 비공개 릴레이의 망으로 들어오면 알아챈다. 로그인하지 않아도 알 수 있다', async () => {
  const env = makeEnv();
  for (const [name, asn] of Object.entries(RELAY)) {
    assert.equal(await net(env, IPHONE, asn), true, `아이폰, ${name}`);
    assert.equal(await net(env, MAC, asn), true, `맥·아이패드, ${name}`);
  }
});

test('통신사 망의 아이폰, 안드로이드, 망을 알 수 없는 때는 숨긴 것으로 보지 않는다', async () => {
  const env = makeEnv();
  assert.equal(await net(env, IPHONE, HOME), false);
  assert.equal(await net(env, GALAXY, RELAY.클라우드플레어), false);
  assert.equal(await net(env, IPHONE, undefined), false);
});

// ───────── 확인한 결과를 횟수로만 남기기 ─────────

const tell = (env, cookie, result, { ua = IPHONE, asn = HOME, now = NOW } = {}) => call(env, 'POST', '/api/kid/door', {
  cookie, body: { result }, headers: { 'User-Agent': ua }, cf: { asn }, now,
});
const counts = async (env) => (await env.DB.prepare('SELECT * FROM ebs_door ORDER BY date, hidden, device, result').all()).results;

test('확인한 결과를 날짜·기기 종류·숨김 여부별 횟수로만 센다. 누구의 것인지는 남기지 않는다', async () => {
  const env = makeEnv(); await setupParent(env);
  const kid = await signupKid(env);
  for (const [result, more] of [['shut', { asn: RELAY.패스틀리 }], ['shut', { asn: RELAY.아카마이 }], ['open', {}], ['open', { ua: GALAXY }], ['unknown', {}], ['forced', {}], ['reported', {}]]) {
    assert.equal((await tell(env, kid, result, more)).status, 200, result);
  }
  const day = '2026-12-28';
  assert.deepEqual(await counts(env), [
    { date: day, hidden: 0, device: '아이폰', result: 'forced', n: 1 },
    { date: day, hidden: 0, device: '아이폰', result: 'open', n: 1 },
    { date: day, hidden: 0, device: '아이폰', result: 'reported', n: 1 },
    { date: day, hidden: 0, device: '아이폰', result: 'unknown', n: 1 },
    { date: day, hidden: 0, device: '안드로이드', result: 'open', n: 1 },
    { date: day, hidden: 1, device: '아이폰', result: 'shut', n: 2 },
  ]);
});

test('정해진 결과가 아니면 받지 않고, 로그인하지 않은 요청도 받지 않는다', async () => {
  const env = makeEnv(); await setupParent(env);
  const kid = await signupKid(env);
  for (const bad of ['', 'OPEN', '<b>', null, 3, ['open'], 'constructor']) assert.equal((await tell(env, kid, bad)).status, 400, String(bad));
  assert.equal((await tell(env, undefined, 'open')).status, 401);
  assert.deepEqual(await counts(env), []);
});

test('횟수는 30일이 지나면 정시 작업이 지운다', async () => {
  const env = makeEnv(); await setupParent(env);
  const kid = await signupKid(env);
  await tell(env, kid, 'open', { now: new Date('2026-11-27T01:00:00Z') });
  await tell(env, kid, 'open', { now: new Date('2026-11-28T01:00:00Z') });
  await runSchedule(env, NOW);
  assert.deepEqual((await counts(env)).map((r) => r.date), ['2026-11-28']);
});

// ───────── 이미 쓰고 있는 앱의 자료 ─────────

test('쓰고 있던 앱에는 횟수 표만 더해지고 다른 자료는 그대로다', async () => {
  const env = makeEnv(); await setupParent(env);
  await signupKid(env);
  await env.DB.prepare('DROP TABLE ebs_door').run(); // 이 기능이 생기기 전의 자료
  const dump = async () => JSON.stringify(await Promise.all(['settings', 'families', 'parents', 'kids', 'sessions'].map(async (t) => (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results)));
  const before = await dump();
  const again = makeEnv(); again.DB = env.DB.reopen();
  await ensureSchema(again);
  assert.deepEqual(await counts(again), []);
  assert.equal(await dump(), before);
});

test('이 코드보다 새 판의 자료는 옮기려 들지 않는다(배포 중이거나 앞 판으로 되돌렸을 때)', async () => {
  const env = makeEnv(); await setupParent(env);
  await signupKid(env);
  await env.DB.prepare("UPDATE settings SET value = '9' WHERE key = 'schema_version'").run();
  const again = makeEnv(); again.DB = env.DB.reopen();
  await ensureSchema(again);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM kids').first('n'), 1);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'backup_%'").first('n'), 0);
});

// ───────── 화면 쪽 판단 ─────────

const cors = () => Promise.reject(new TypeError('Load failed')); // 허락 머리말이 없는 답이거나 연결이 안 될 때 브라우저가 던지는 것
const answers = (table) => {
  const asked = [];
  const fetcher = async (url, init) => {
    asked.push({ url, ...init });
    const answer = table[url === '/api/net' ? 'net' : init.mode];
    return typeof answer === 'function' ? answer(init) : answer;
  };
  return { fetcher, asked };
};
const page = (status) => new Response(null, { status });
const hidden = (value) => () => Response.json({ hidden: value });

test('EBS가 답하면 열린 것이다. 내용을 받지 않고, 누구인지 알 수 있는 것은 보내지 않는다', async () => {
  const { fetcher, asked } = answers({ cors: page(200) });
  assert.equal(await knock(LINK, { fetcher }), 'open');
  assert.equal(asked.length, 1);
  const [{ url, method, credentials, referrerPolicy, cache }] = asked;
  assert.deepEqual({ url, method, credentials, referrerPolicy, cache }, { url: LINK, method: 'HEAD', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
});

test('막는 화면이 오면 막힌 것이다(허락 머리말이 없어서 읽지 못하는 답도 막힌 것으로 본다)', async () => {
  assert.equal(await knock(LINK, answers({ cors: page(403) })), 'shut');
  assert.equal(await knock(LINK, answers({ cors, 'no-cors': page(200) })), 'shut');
});

test('연결이 잠깐 끊겨 첫 물음만 실패한 것을 막힌 것으로 보지 않는다', async () => {
  let first = true;
  const hiccup = () => { if (first) { first = false; return cors(); } return page(200); };
  assert.equal(await knock(LINK, answers({ cors: hiccup, 'no-cors': page(200) })), 'open');
});

const slow = (init) => new Promise((_, no) => { init.signal.addEventListener('abort', () => no(new DOMException('시간 초과', 'AbortError'))); });

test('연결이 안 되는 것(cut)과 너무 늦는 것(late)을 가르고, 어느 쪽도 막힌 것으로 보지 않는다', async () => {
  assert.equal(await knock(LINK, answers({ cors, 'no-cors': cors })), 'cut');
  const late = answers({ cors: slow, 'no-cors': page(200) });
  assert.equal(await knock(LINK, { ...late, wait: 20 }), 'late');
  assert.equal(late.asked.length, 1);
});

test('접속을 숨기는지 묻는 답의 내용이 오다가 멈춰도 정한 시간 안에 끝난다', { timeout: 2000 }, async () => {
  const stuck = (init) => ({ json: () => slow(init) }); // 머리말만 오고 내용은 오지 않는다
  assert.equal(await hidesAddress({ ...answers({ net: stuck }), wait: 20 }), 'late');
  assert.equal(await hidesAddress(answers({ net: hidden(true) })), true);
  assert.equal(await hidesAddress(answers({ net: cors })), 'cut');
  assert.equal(await hidesAddress(answers({ net: page(500) })), 'late'); // 서버에는 닿았으니 끊긴 것은 아니다
});

test('문 상태: 비공개 릴레이가 먼저, 그다음 막힘, 인터넷 끊김. 느린 것을 끊긴 것으로 보지 않는다', async () => {
  const door = async (table) => { const { door: kind, ebs } = await checkDoor(LINK, { ...answers(table), wait: 20 }); return [kind, ebs]; };
  const open = { cors: page(200) }; const shut = { cors, 'no-cors': page(200) }; const dead = { cors, 'no-cors': cors };
  assert.deepEqual(await door({ net: hidden(false), ...open }), ['open', 'open']);
  assert.deepEqual(await door({ net: hidden(true), ...open }), ['relay', 'open']); // 지금은 열려도 다음 접속은 막힐 수 있다
  assert.deepEqual(await door({ net: hidden(true), ...shut }), ['relay', 'shut']);
  assert.deepEqual(await door({ net: hidden(false), ...shut }), ['shut', 'shut']);
  assert.deepEqual(await door({ net: cors, ...dead }), ['offline', 'unknown']);
  assert.deepEqual(await door({ net: hidden(false), ...dead }), ['unknown', 'unknown']); // EBS만 답이 없다
  assert.deepEqual(await door({ net: slow, cors: slow }), ['unknown', 'unknown']); // 둘 다 늦다
  assert.deepEqual(await door({ net: cors, cors: slow }), ['unknown', 'unknown']);
  assert.deepEqual(await door({ net: page(500), ...open }), ['open', 'open']); // 우리 서버가 답을 못 해도 강의는 볼 수 있다
  assert.deepEqual(await door({ net: page(500), ...dead }), ['unknown', 'unknown']);
});

// ───────── 문지기: 상태를 들고 있다가, 막혀 있는 동안 저절로 다시 확인한다 ─────────

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); }; // 확인이 끝날 때까지
function keeper(t, first = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW.getTime() });
  const world = { ebs: 'open', hidden: false, awake: true, asked: 0, ...first };
  const log = { changes: [], told: [] };
  const fetcher = async (url, init) => {
    if (url === '/api/net') return world.hidden === 'late' ? page(500) : world.hidden === 'cut' ? cors() : Response.json({ hidden: world.hidden });
    world.asked += 1;
    if (world.wait) await world.wait;
    if (world.ebs === 'open') return page(200);
    return init.mode === 'cors' || world.ebs === 'none' ? cors() : page(200); // none 은 EBS가 답하지 않는 것
  };
  const door = doorkeeper({ onChange: () => log.changes.push([door.kind, door.busy, door.note]), tell: (r) => log.told.push(r), awake: () => world.awake, options: { fetcher } });
  return { door, world, log, pass: async (ms) => { t.mock.timers.tick(ms); await settle(); } };
}

test('막혀 있으면 저절로 다시 확인하다가, 열리면 한 번 알려 준다', async (t) => {
  const { door, world, log, pass } = keeper(t, { ebs: 'shut' });
  door.look(LINK); await settle();
  assert.equal(door.kind, 'shut');
  await pass(20000); await pass(20000);
  assert.equal(world.asked, 9); // 막힌 답은 세 번 물어 확인한다: 세 차례
  assert.equal(log.changes.length, 1); // 그대로면 화면을 다시 그리지 않는다
  world.ebs = 'open';
  await pass(20000);
  assert.deepEqual([door.kind, door.cheer, log.changes.length], ['open', true, 2]);
  await pass(600000);
  assert.equal(world.asked, 10); // 열린 뒤에는 더 묻지 않는다
  assert.deepEqual(log.told, ['shut', 'open']); // 같은 답은 한 번만 센다
});

test('EBS가 답하지 않은 것을 열렸다고 하지 않는다. 막혀 있던 문은 답이 올 때까지 막힌 것으로 둔다', async (t) => {
  const { door, world, log, pass } = keeper(t, { ebs: 'shut' });
  door.look(LINK); await settle();
  world.ebs = 'none';
  await pass(20000);
  assert.deepEqual([door.kind, door.cheer, log.changes.length], ['shut', false, 1]);
  door.retry(); await pass(600);
  assert.equal(door.kind, 'shut');
  assert.match(door.note, /확인하지 못했어요/); // 아직 닫혀 있다고도 하지 않는다
  world.ebs = 'open';
  await pass(20000);
  assert.deepEqual([door.kind, door.cheer, door.note], ['open', true, '']);
});

test('비공개 릴레이가 켜져 있던 기기는, 꺼졌다는 답을 받기 전에는 끈 것으로 보지 않는다', async (t) => {
  const { door, world, pass } = keeper(t, { hidden: true });
  door.look(LINK); await settle();
  world.hidden = 'late'; // 우리 서버가 답하지 못했다. EBS는 지금 열려 있다
  await pass(8000);
  assert.equal(door.kind, 'relay');
  Object.assign(world, { hidden: 'cut', ebs: 'none' });
  await pass(8000);
  assert.equal(door.kind, 'offline');
  Object.assign(world, { hidden: false }); // 껐다. 그런데 EBS는 아직 답이 없다
  await pass(5000);
  assert.deepEqual([door.kind, door.cheer], ['open', false]); // 모르면 막지는 않되, 열렸다고 알리지도 않는다
});

test('답을 받지 못하고 열어 준 문은 돌아올 때마다 다시 확인한다', async (t) => {
  const { door, world, pass } = keeper(t, { ebs: 'none' });
  door.look(LINK); await settle();
  assert.equal(door.kind, 'open');
  world.ebs = 'shut';
  await pass(5000);
  door.look(LINK); await settle(); // 하얀 화면을 보고 바로 돌아왔다
  assert.equal(door.kind, 'shut');
});

test('화면을 보고 있지 않으면 저절로 확인하지 않고, 돌아오면 바로 확인한다', async (t) => {
  const { door, world, pass } = keeper(t, { hidden: true });
  door.look(LINK); await settle();
  assert.equal(door.kind, 'relay');
  world.awake = false;
  await pass(60000);
  assert.equal(world.asked, 1);
  Object.assign(world, { awake: true, hidden: false }); // 설정 앱에서 끄고 돌아왔다
  door.look(LINK); await settle();
  assert.deepEqual([door.kind, door.cheer], ['open', true]);
});

test('보고 있지 않은 동안 차례가 지나갔어도, 돌아온 뒤에는 저절로 하는 확인이 이어진다', async (t) => {
  const { door, world, pass } = keeper(t, { ebs: 'shut' });
  door.look(LINK); await settle();
  world.awake = false;
  await pass(20000); await pass(20000);
  Object.assign(world, { awake: true, ebs: 'open' }); // 도장을 찍는 중이라 look 을 부르지 못하고 돌아왔다
  await pass(20000);
  assert.equal(door.kind, 'open');
});

test('열려 있던 문은 1분 동안 다시 묻지 않고, 지나거나 다른 강의면 새로 확인할 때까지 열린 것으로 보지 않는다', async (t) => {
  const { door, world, pass } = keeper(t);
  door.look(LINK);
  assert.equal(door.kind, null); // 확인하는 중
  await settle();
  await pass(59000); door.look(LINK); await settle();
  assert.deepEqual([door.kind, world.asked], ['open', 1]);
  await pass(1000); door.look(LINK);
  assert.equal(door.kind, null);
  await settle();
  door.look(LINK.replace('100006190', '100007141'));
  assert.equal(door.kind, null);
  await settle();
  assert.deepEqual([door.kind, world.asked], ['open', 3]);
});

test('손으로 다시 확인하면 확인하는 중임을 보여 주고, 그대로면 한마디를 남긴다', async (t) => {
  const { door, log, pass, world } = keeper(t, { hidden: true });
  door.look(LINK); await settle();
  door.retry();
  assert.deepEqual(log.changes.at(-1), ['relay', true, '']);
  await settle();
  assert.equal(door.busy, true); // 눌린 것이 눈에 보이게 잠깐은 기다린다
  await pass(600);
  assert.equal(door.busy, false);
  assert.match(door.note, /^아직 켜져 있어요/);
  world.hidden = false;
  door.retry(); await pass(600);
  assert.deepEqual([log.changes.at(-1), door.cheer], [['open', false, ''], true]);
  door.retry(); // 열린 뒤 한 번 더 누르면, 답이 오기 전에는 방금 열렸다고 하지 않는다
  assert.deepEqual([door.busy, door.cheer], [true, false]);
});

test('확인하는 사이에 새로 확인을 시작하면 앞의 답은 버리고, 확인하는 중에 멈춰 있지 않는다', async (t) => {
  const { door, world, pass } = keeper(t, { ebs: 'shut' });
  door.look(LINK); await settle();
  let release; world.wait = new Promise((r) => { release = r; });
  door.retry(); // 느린 확인
  world.wait = null; world.ebs = 'open';
  door.look(LINK); await settle();
  assert.deepEqual([door.kind, door.busy], ['open', false]);
  world.ebs = 'shut'; release(); await pass(600);
  assert.deepEqual([door.kind, door.busy], ['open', false]);
});
