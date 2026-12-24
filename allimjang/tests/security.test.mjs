// 권한 전수 점검. 워커가 맡는 모든 경로를 표로 적고 한 번에 확인한다.
// 경로를 새로 만들면 아래 표에도 적어야 한다(맨 아래 시험이 빠진 경로를 잡는다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { makeEnv, call, setupParent, signupKid, kidIdOf, addTask } from './helpers/env.mjs';

const NOW = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const DATE = '2026-12-28';
const ROOT = new URL('../', import.meta.url);

// who: 누가 부를 수 있는가. public(누구나) · kid(아이) · parent(부모) · either(사진: 아이 본인 또는 부모)
const ROUTES = [
  ['POST', '/api/kid/signup', 'public'], ['POST', '/api/kid/login', 'public'], ['POST', '/api/kid/logout', 'public'],
  ['GET', '/api/kid/me', 'kid'], ['POST', '/api/kid/grade', 'kid'], ['GET', '/api/kid/today', 'kid'], ['POST', '/api/kid/report', 'kid'],
  ['POST', '/api/kid/items/1/done', 'kid'], ['POST', '/api/kid/items/1/undo', 'kid'], ['POST', '/api/kid/items/1/photo', 'kid'],
  ['GET', '/api/photo/1', 'either'],
  ['GET', '/api/parent/state', 'public'], ['POST', '/api/parent/setup', 'public'], ['POST', '/api/parent/login', 'public'],
  ['POST', '/api/parent/logout', 'public'],
  ['GET', '/api/parent/tasks', 'parent'], ['POST', '/api/parent/tasks', 'parent'], ['PUT', '/api/parent/tasks/1', 'parent'],
  ['DELETE', '/api/parent/tasks/1', 'parent'], ['POST', '/api/parent/tasks/1/position', 'parent'],
  ['GET', '/api/parent/skips', 'parent'], ['POST', '/api/parent/skips', 'parent'], ['DELETE', '/api/parent/skips/1', 'parent'],
  ['GET', '/api/parent/overview', 'parent'], ['GET', '/api/parent/history', 'parent'], ['POST', '/api/parent/days/reopen', 'parent'],
  ['POST', '/api/parent/items/1/done', 'parent'], ['POST', '/api/parent/items/1/undo', 'parent'],
  ['GET', '/api/parent/settings', 'parent'], ['PUT', '/api/parent/settings', 'parent'], ['POST', '/api/parent/family-code/rotate', 'parent'],
  ['PUT', '/api/parent/password', 'parent'], ['GET', '/api/parent/auth-events', 'parent'], ['POST', '/api/parent/mail/test', 'parent'],
  ['PUT', '/api/parent/kids/1', 'parent'], ['DELETE', '/api/parent/kids/1', 'parent'], ['POST', '/api/parent/kids/1/password', 'parent'],
  ['GET', '/api/parent/curriculum', 'parent'], ['POST', '/api/parent/curriculum/apply', 'parent'], ['GET', '/api/parent/catalog', 'parent'],
];
const bodyFor = (method) => (method === 'GET' || method === 'DELETE' ? undefined : {});

async function home() {
  const env = makeEnv();
  const parent = await setupParent(env);
  const garam = await signupKid(env, { loginId: 'garam', name: '가람' });
  const narae = await signupKid(env, { loginId: 'narae', name: '나래' });
  const garamId = await kidIdOf(env, 'garam');
  const taskId = await addTask(env, garamId, { title: '독서', proof: 'note' });
  const today = await (await call(env, 'GET', '/api/kid/today', { cookie: garam, now: NOW })).json();
  return { env, parent, garam, narae, garamId, taskId, itemId: today.items[0].id };
}

test('로그인 없이 부르면 모든 보호 경로가 401이다', async () => {
  const { env } = await home();
  for (const [method, path, who] of ROUTES.filter((r) => r[2] !== 'public')) {
    const res = await call(env, method, path, { body: bodyFor(method), now: NOW });
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal((await res.json()).error.code, 'LOGIN_REQUIRED', `${method} ${path} (${who})`);
  }
});

test('아이 쿠키로는 부모 경로를, 부모 쿠키로는 아이 경로를 부를 수 없다', async () => {
  const { env, garam, parent } = await home();
  for (const [method, path] of ROUTES.filter((r) => r[2] === 'parent')) {
    const res = await call(env, method, path, { cookie: garam, body: bodyFor(method), now: NOW });
    assert.equal(res.status, 401, `아이 쿠키 ${method} ${path}`);
  }
  for (const [method, path] of ROUTES.filter((r) => r[2] === 'kid')) {
    const res = await call(env, method, path, { cookie: parent, body: bodyFor(method), now: NOW });
    assert.equal(res.status, 401, `부모 쿠키 ${method} ${path}`);
  }
  // 아이 쿠키의 이름만 부모 것으로 바꿔도 통하지 않는다.
  const forged = garam.replace('__Host-kid=', '__Host-parent=');
  assert.equal((await call(env, 'GET', '/api/parent/settings', { cookie: forged, now: NOW })).status, 401);
});

test('다른 아이의 과제에는 손댈 수 없다(없는 것으로 답한다)', async () => {
  const { env, narae, garam, itemId } = await home();
  const asNarae = (method, path, extra = {}) => call(env, method, path, { cookie: narae, now: NOW, ...extra });
  assert.equal((await asNarae('POST', `/api/kid/items/${itemId}/done`, { body: { date: DATE, note: '재미있었다' } })).status, 404);
  assert.equal((await asNarae('POST', `/api/kid/items/${itemId}/undo`, { body: { date: DATE } })).status, 404);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
  const up = await asNarae('POST', `/api/kid/items/${itemId}/photo?date=${DATE}`, { raw: jpeg, headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal(up.status, 404);
  assert.equal((await asNarae('GET', `/api/photo/${itemId}`)).status, 404);
  // 가람의 과제는 그대로다.
  const today = await (await call(env, 'GET', '/api/kid/today', { cookie: garam, now: NOW })).json();
  assert.equal(today.items[0].done, false);
  // 나래의 오늘에는 가람의 과제가 보이지 않는다.
  assert.deepEqual((await (await asNarae('GET', '/api/kid/today')).json()).items, []);
});

test('부모가 없는 아이·과제 번호를 넣으면 거절하고 아무것도 바뀌지 않는다', async () => {
  const { env, parent } = await home();
  const P = (method, path, body) => call(env, method, path, { cookie: parent, body, now: NOW });
  const before = JSON.stringify((await env.DB.prepare('SELECT * FROM tasks').all()).results);
  const cases = [
    ['GET', '/api/parent/tasks?kid=9999'], ['POST', '/api/parent/tasks', { kid: 9999, kind: 'plain', title: '과제', weekdays: [1], proof: 'check' }],
    ['PUT', '/api/parent/tasks/9999', { title: '과제' }], ['DELETE', '/api/parent/tasks/9999'], ['POST', '/api/parent/tasks/9999/position', { start: 3 }],
    ['GET', '/api/parent/skips?kid=9999'], ['POST', '/api/parent/skips', { kid: 9999, date: DATE }], ['DELETE', '/api/parent/skips/9999'],
    ['GET', '/api/parent/history?kid=9999&month=2026-12'], ['POST', '/api/parent/days/reopen', { kid: 9999, date: DATE }],
    ['POST', '/api/parent/items/9999/done', {}], ['POST', '/api/parent/items/9999/undo', {}],
    ['PUT', '/api/parent/kids/9999', { name: '다솜' }], ['DELETE', '/api/parent/kids/9999'], ['POST', '/api/parent/kids/9999/password', { password: 'pw1234' }],
    ['GET', '/api/parent/curriculum?kid=9999'],
  ];
  for (const [method, path, body] of cases) {
    const res = await P(method, path, body);
    // 주소에 든 번호가 없으면 404, 본문에 든 아이 번호가 없으면 400("아이를 골라 주세요")으로 답한다.
    const inBody = body && 'kid' in body;
    assert.equal(res.status, inBody ? 400 : 404, `${method} ${path}`);
  }
  assert.equal(JSON.stringify((await env.DB.prepare('SELECT * FROM tasks').all()).results), before);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM kids').first('n'), 2);
});

test('기록을 바꾸는 요청은 다른 출처에서 오면 403이다(출처가 없어도)', async () => {
  const { env, parent, garam } = await home();
  for (const [method, path, who] of ROUTES.filter((r) => r[0] !== 'GET')) {
    const cookie = who === 'parent' ? parent : garam;
    for (const origin of ['https://evil.example', 'null', '']) {
      const res = await call(env, method, path, { cookie, body: bodyFor(method), now: NOW, headers: { Origin: origin } });
      assert.equal(res.status, 403, `${method} ${path} Origin=${origin || '(없음)'}`);
      assert.equal((await res.json()).error.code, 'BAD_ORIGIN');
    }
  }
});

test('모든 API 응답에는 보호 머리말이 있고 저장되지 않는다', async () => {
  const { env, parent, garam } = await home();
  for (const [method, path, who] of ROUTES) {
    const cookie = who === 'parent' ? parent : who === 'public' ? undefined : garam;
    const res = await call(env, method, path, { cookie, body: bodyFor(method), now: NOW });
    const name = `${method} ${path} → ${res.status}`;
    assert.ok(res.status < 500, name);
    assert.match(res.headers.get('Content-Security-Policy') || '', /script-src 'self'/, name);
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff', name);
    assert.match(res.headers.get('Cache-Control') || '', /no-store/, name);
  }
});

test('소감에 꾸러미 글자를 넣어도 글자 그대로 저장하고 돌려준다', async () => {
  const { env, parent, garam, itemId } = await home();
  const evil = '<img src=x onerror=alert(1)>';
  const done = await call(env, 'POST', `/api/kid/items/${itemId}/done`, { cookie: garam, body: { date: DATE, note: evil }, now: NOW });
  assert.equal(done.status, 200);
  assert.match(done.headers.get('Content-Type'), /^application\/json/);
  assert.equal((await done.json()).item.note, evil);
  const today = await (await call(env, 'GET', '/api/kid/today', { cookie: garam, now: NOW })).json();
  assert.equal(today.items[0].note, evil);
  const overview = await (await call(env, 'GET', `/api/parent/overview?date=${DATE}`, { cookie: parent, now: NOW })).json();
  assert.equal(overview.kids[0].items[0].note, evil);
});

test('이름·과제 이름에 넣은 꾸러미 글자와 SQL 조각도 글자 그대로 남는다', async () => {
  const { env, parent, garamId } = await home();
  const P = (method, path, body) => call(env, method, path, { cookie: parent, body, now: NOW });
  const title = "<script>alert(1)</script>'; DROP TABLE kids;--";
  const made = await P('POST', '/api/parent/tasks', { kid: garamId, kind: 'plain', title, subject: '', weekdays: [1, 2, 3, 4, 5, 6, 7], proof: 'check' });
  assert.equal(made.status, 200);
  const { tasks } = await (await P('GET', `/api/parent/tasks?kid=${garamId}`)).json();
  assert.ok(tasks.some((t) => t.title === title));
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM kids').first('n'), 2);
  const name = '"><b>가람</b>';
  assert.equal((await P('PUT', `/api/parent/kids/${garamId}`, { name })).status, 200);
  const settings = await (await P('GET', '/api/parent/settings')).json();
  assert.equal(settings.kids.find((k) => k.id === garamId).name, name);
});

test('응답에는 비밀 값이 나가지 않는다', async () => {
  const { env, parent, garam } = await home();
  await call(env, 'PUT', '/api/parent/settings', { cookie: parent, now: NOW, body: { relayKey: 'k'.repeat(40) } });
  const secrets = (await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('parent_pw', 'relay_key')").all()).results.map((r) => r.value);
  const pwHashes = (await env.DB.prepare('SELECT pw FROM kids').all()).results.map((r) => r.pw);
  const tokens = (await env.DB.prepare('SELECT * FROM sessions').all()).results.flatMap((r) => Object.values(r).filter((v) => typeof v === 'string' && v.length >= 40));
  assert.equal(secrets.length, 2);
  for (const [method, path, who] of ROUTES.filter((r) => r[0] === 'GET' && r[1] !== '/api/photo/1')) {
    const cookie = who === 'parent' ? parent : who === 'public' ? undefined : garam;
    const text = await (await call(env, method, path, { cookie, now: NOW })).text();
    for (const secret of [...secrets, ...pwHashes, ...tokens]) assert.ok(!text.includes(secret), `${path} 응답에 비밀 값`);
    assert.ok(!/setup_code|parent_pw|"pw"/.test(text), `${path} 응답에 내부 이름`);
  }
  // 아이 화면의 응답에는 가족 코드가 없다.
  const family = await env.DB.prepare("SELECT value FROM settings WHERE key = 'family_code'").first('value');
  for (const path of ['/api/kid/me', '/api/kid/today']) {
    assert.ok(!(await (await call(env, 'GET', path, { cookie: garam, now: NOW })).text()).includes(family), path);
  }
});

test('깨진 요청에도 내부 정보 없이 code와 message만 답한다', async () => {
  const { env, parent } = await home();
  const tries = [
    ['POST', '/api/parent/tasks', { raw: '{"kid":', headers: { 'Content-Type': 'application/json' } }],
    ['POST', '/api/parent/tasks', { raw: 'x'.repeat(30000), headers: { 'Content-Type': 'application/json' } }],
    ['PUT', '/api/parent/settings', { body: { vacationStart: "2026-12-01'; DROP TABLE kids;--" } }],
    ['GET', '/api/parent/overview?date=../../etc/passwd', {}],
    ['GET', '/api/parent/history?kid=1%20OR%201=1&month=2026-12', {}],
    ['GET', '/api/parent/tasks/../../kid/me', {}],
  ];
  for (const [method, path, extra] of tries) {
    const res = await call(env, method, path, { cookie: parent, now: NOW, ...extra });
    assert.ok(res.status >= 400 && res.status < 500, `${method} ${path} → ${res.status}`);
    const data = await res.json();
    assert.deepEqual(Object.keys(data), ['error']);
    assert.deepEqual(Object.keys(data.error).sort(), ['code', 'message']);
    assert.ok(!/SQLITE|stack|at \w+ \(|\.js:\d/.test(JSON.stringify(data)), JSON.stringify(data));
  }
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM kids').first('n'), 2);
});

// ----- 소스 점검 -----
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const filesIn = (dir, ext) => readdirSync(new URL(dir, ROOT)).filter((f) => f.endsWith(ext)).map((f) => dir + f);

test('화면 코드는 응답 값을 꾸러미로 끼워 넣지 않는다', () => {
  const scripts = [...filesIn('public/', '.js'), ...filesIn('public/parent/', '.js')];
  assert.ok(scripts.length >= 10);
  for (const path of scripts) {
    const code = read(path);
    assert.ok(!/\bouterHTML\b|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(|setTimeout\s*\(\s*['"`]/.test(code), path);
    if (path !== 'public/sprout.js') assert.ok(!/innerHTML/.test(code), `${path} 에 innerHTML`);
  }
  // sprout.js 의 innerHTML 은 한 곳뿐이고, 고정된 그림 함수의 결과만 넣는다.
  const sprout = read('public/sprout.js');
  assert.deepEqual(sprout.match(/innerHTML[^;\n]*/g), ['innerHTML = sproutSvg(options)']);
  assert.ok(!/fetch\(|api\(/.test(sprout), 'sprout.js 는 서버 응답을 다루지 않는다');
});

test('화면 파일에는 인라인 스크립트·인라인 스타일·바깥 스크립트가 없다', () => {
  for (const path of ['public/index.html', 'public/parent/index.html']) {
    const html = read(path);
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${path} 인라인 스크립트`);
    assert.ok(!/<script[^>]*\bsrc=["']https?:/i.test(html), `${path} 바깥 스크립트`);
    assert.ok(!/\son\w+\s*=/i.test(html), `${path} 인라인 이벤트`);
    assert.ok(!/\sstyle\s*=/i.test(html) && !/<style/i.test(html), `${path} 인라인 스타일`);
  }
});

test('SQL은 값을 문자열로 이어 붙이지 않는다', () => {
  const sources = [...filesIn('src/', '.js'), ...filesIn('src/routes/', '.js')];
  for (const path of sources) {
    const code = read(path);
    for (const m of code.matchAll(/prepare\(\s*(`[^`]*`|'[^']*'|"[^"]*")/g)) {
      assert.ok(!m[1].includes('${'), `${path}: ${m[1].slice(0, 60)}`);
    }
    // prepare 의 인자는 항상 고정 문자열이다(변수나 이어 붙인 식이 아니다).
    // 예외는 표를 만드는 한 곳(db.js 의 고정 목록 TABLES)뿐이다.
    const loose = [...code.matchAll(/prepare\(\s*([^`'"\s][^)]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(loose, path === 'src/db.js' ? ['sql'] : [], `${path}: 고정 문자열이 아닌 prepare`);
  }
});

test('경로 표에 빠진 경로가 없다', () => {
  const table = ROUTES.map(([method, path]) => `${method} ${path}`);
  for (const path of filesIn('src/routes/', '.js')) {
    const code = read(path);
    for (const m of code.matchAll(/key === '([A-Z]+ \/api\/[^']+)'/g)) assert.ok(table.includes(m[1]), `표에 없음: ${m[1]} (${path})`);
    for (const m of code.matchAll(/\/\^(\\\/api(?:\\\/|[^/\n])+)\$\//g)) {
      const pattern = new RegExp(`^${m[1]}$`);
      assert.ok(ROUTES.some(([, p]) => pattern.test(p)), `표에 없음: ${m[1]} (${path})`);
    }
  }
});
