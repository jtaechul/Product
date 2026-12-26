// 권한 전수 점검. 워커가 맡는 모든 경로를 표로 적고 한 번에 확인한다.
// 경로를 새로 만들면 helpers/routes.mjs 의 표에도 적어야 한다(맨 아래 시험이 빠진 경로를 잡는다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BOX } from './helpers/smtp.mjs';
import { makeEnv, call, setupParent, setupAdmin, signupKid, kidIdOf, addTask, connectGmail } from './helpers/env.mjs';
import { ROUTES, bodyFor } from './helpers/routes.mjs';

const NOW = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const DATE = '2026-12-28';
const ROOT = new URL('../', import.meta.url);

async function home() {
  const env = makeEnv();
  const parent = await setupParent(env);
  const admin = await setupAdmin(env);
  const garam = await signupKid(env, { loginId: 'garam', name: '가람' });
  const narae = await signupKid(env, { loginId: 'narae', name: '나래' });
  const garamId = await kidIdOf(env, 'garam');
  const taskId = await addTask(env, garamId, { title: '독서', proof: 'note' });
  const today = await (await call(env, 'GET', '/api/kid/today', { cookie: garam, now: NOW })).json();
  const cookieFor = (who) => ({ parent, admin, kid: garam, either: garam, public: undefined })[who];
  return { env, parent, admin, garam, narae, garamId, taskId, itemId: today.items[0].id, cookieFor };
}

test('로그인 없이 부르면 모든 보호 경로가 401이다', async () => {
  const { env } = await home();
  for (const [method, path, who] of ROUTES.filter((r) => r[2] !== 'public')) {
    const res = await call(env, method, path, { body: bodyFor(method), now: NOW });
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal((await res.json()).error.code, 'LOGIN_REQUIRED', `${method} ${path} (${who})`);
  }
});

test('한 역할의 쿠키로는 다른 역할의 경로를 부를 수 없다. 쿠키 이름을 바꿔도 안 된다', async () => {
  const { env, cookieFor } = await home();
  const roles = ['kid', 'parent', 'admin'];
  for (const [method, path, who] of ROUTES.filter((r) => roles.includes(r[2]))) {
    for (const other of roles.filter((r) => r !== who)) {
      const cookie = cookieFor(other);
      for (const c of [cookie, cookie.replace(/__Host-\w+/, `__Host-${who}`)]) {
        const res = await call(env, method, path, { cookie: c, body: bodyFor(method), now: NOW });
        assert.equal(res.status, 401, `${other} 쿠키로 ${method} ${path}`);
      }
    }
  }
  assert.equal((await call(env, 'GET', '/api/photo/1', { cookie: cookieFor('admin'), now: NOW })).status, 401);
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
  const { env, cookieFor } = await home();
  for (const [method, path, who] of ROUTES.filter((r) => r[0] !== 'GET')) {
    const cookie = cookieFor(who);
    for (const origin of ['https://evil.example', 'null', '']) {
      const res = await call(env, method, path, { cookie, body: bodyFor(method), now: NOW, headers: { Origin: origin } });
      assert.equal(res.status, 403, `${method} ${path} Origin=${origin || '(없음)'}`);
      assert.equal((await res.json()).error.code, 'BAD_ORIGIN');
    }
  }
});

test('모든 API 응답에는 보호 머리말이 있고 저장되지 않는다', async () => {
  const { env, cookieFor } = await home();
  for (const [method, path, who] of ROUTES) {
    const cookie = cookieFor(who);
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
  const { env, parent, garam, cookieFor } = await home();
  await connectGmail(env);
  assert.equal((await call(env, 'POST', '/api/parent/invite', { cookie: parent, body: {}, now: NOW })).status, 200);
  const list = async (sql) => (await env.DB.prepare(sql).all()).results.map((r) => r.v);
  const secrets = await list("SELECT value AS v FROM settings WHERE key IN ('admin_pw', 'mail_pass')");
  assert.equal(secrets.length, 2);
  secrets.push(BOX.pass, ...env.PHOTOS.map.values());
  secrets.push(...await list('SELECT pw AS v FROM kids'), ...await list('SELECT pw AS v FROM parents'), ...await list('SELECT token_hash AS v FROM sessions'));
  assert.ok(secrets.length >= 9);
  const family = await list('SELECT family_code AS v FROM families');
  const invites = await list('SELECT code AS v FROM invites');
  for (const [method, path, who] of ROUTES.filter((r) => r[0] === 'GET' && r[1] !== '/api/photo/1')) {
    const text = await (await call(env, method, path, { cookie: cookieFor(who), now: NOW })).text();
    for (const secret of secrets) assert.ok(!text.includes(secret), `${path} 응답에 비밀 값`);
    assert.ok(!/setup_code|parent_pw|admin_pw|"pw"/.test(text), `${path} 응답에 내부 이름`);
    // 가족 코드와 초대 코드는 그 가정 부모의 설정 화면에만 나온다.
    if (path !== '/api/parent/settings') for (const code of [...family, ...invites]) assert.ok(!text.includes(code), `${path} 응답에 코드`);
  }
  for (const path of ['/api/kid/me', '/api/kid/today']) assert.equal((await call(env, 'GET', path, { cookie: garam, now: NOW })).status, 200);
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
  const scripts = [...filesIn('public/', '.js'), ...filesIn('public/parent/', '.js'), ...filesIn('public/admin/', '.js')];
  assert.ok(scripts.length >= 11);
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
  for (const path of ['public/index.html', 'public/parent/index.html', 'public/admin/index.html']) {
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
    // 예외는 표를 만들고 옮기는 한 곳(schema.js 의 고정 목록)뿐이다.
    const loose = [...code.matchAll(/prepare\(\s*([^`'"\s][^)]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(loose, path === 'src/schema.js' ? ['sql'] : [], `${path}: 고정 문자열이 아닌 prepare`);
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
