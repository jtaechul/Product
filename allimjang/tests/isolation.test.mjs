// 가정 격리. 가정 둘을 만들고, 나래네의 로그인으로 가람네의 번호를 모든 요청에 넣어 본다.
// helpers/routes.mjs 의 부모·아이 경로가 아래 PROBES 에 하나라도 빠지면 시험이 실패한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, makeFamily, signupKid, kidIdOf, addTask, loginParent } from './helpers/env.mjs';
import { ROUTES } from './helpers/routes.mjs';

const NOW = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const DATE = '2026-12-28';
const JPEG = new Uint8Array(500); JPEG.set([0xff, 0xd8, 0xff, 0xe0]);

async function twoHomes() {
  const env = makeEnv();
  const at = (cookie) => (method, path, extra = {}) => call(env, method, path, { cookie, now: NOW, ...extra });
  const build = async (name, parentId, kidId, kidName, secret) => {
    const f = await makeFamily(env, { name, loginId: parentId });
    const kid = await signupKid(env, { loginId: kidId, name: kidName, familyCode: f.code });
    const id = await kidIdOf(env, kidId);
    await env.DB.prepare('UPDATE kids SET grade = 3 WHERE id = ?').bind(id).run();
    const taskId = await addTask(env, id, { title: `${secret}과제`, proof: 'photo' });
    const pagesId = await addTask(env, id, { title: `${secret}문제집`, kind: 'progress', proof: 'note', unit: '쪽', base_start: 1, per_day: 2, last_no: 50 });
    await addTask(env, id, { kind: 'ebs', title: `${secret}강좌`, proof: 'note', base_start: 1, per_day: 1, last_no: 56, course_id: '100006190' });
    const P = at(f.cookie); const K = at(kid);
    const items = (await (await K('GET', '/api/kid/today')).json()).items;
    assert.equal((await K('POST', `/api/kid/items/${items[0].id}/photo?date=${DATE}`, { raw: JPEG, headers: { 'Content-Type': 'image/jpeg' } })).status, 200);
    assert.equal((await K('POST', `/api/kid/items/${items[1].id}/done`, { body: { date: DATE, note: `${secret}소감` } })).status, 200);
    for (const no of [0, 1, 2]) assert.equal((await K('POST', `/api/kid/items/${items[2].id}/quiz`, { body: { date: DATE, no, pick: 0 } })).status, 200);
    assert.equal((await K('POST', `/api/kid/items/${items[2].id}/done`, { body: { date: DATE } })).status, 200);
    assert.equal((await P('POST', '/api/parent/skips', { body: { kid: id, date: '2026-12-30' } })).status, 200);
    assert.equal((await P('PUT', '/api/parent/settings', { body: { mailTo: [`${kidId}-mail@test.invalid`] } })).status, 200);
    const invite = await (await P('POST', '/api/parent/invite', { body: {} })).json();
    const skipId = await env.DB.prepare('SELECT id FROM skips WHERE kid_id = ?').bind(id).first('id');
    return { ...f, kid, kidId: id, taskId, pagesId, skipId, photoItem: items[0].id, noteItem: items[1].id, quizItem: items[2].id, invite: invite.code, P, K };
  };
  const a = await build('가람네', 'garam_mom', 'garam', '가람', '비밀가');
  const b = await build('나래네', 'narae_mom', 'narae', '나래', '비밀나');
  return { env, a, b };
}

// 가람네의 모든 줄. 나래네가 무엇을 부르든 이 내용은 그대로여야 한다.
async function rowsOf(env, familyId) {
  const out = {};
  for (const table of ['parents', 'invites', 'kids', 'tasks', 'skips', 'days', 'day_items', 'quizzes', 'mail_log', 'sessions', 'auth_events']) {
    out[table] = (await env.DB.prepare(`SELECT * FROM ${table} WHERE family_id = ?`).bind(familyId).all()).results;
  }
  out.family = await env.DB.prepare('SELECT * FROM families WHERE id = ?').bind(familyId).first();
  return JSON.stringify(out);
}

const TASK = { kind: 'plain', title: '과제', subject: '', weekdays: [1], proof: 'check' };
// 번호를 받는 경로: 가람네(a)의 번호를 넣은 요청과 기대하는 답. 주소의 번호면 404, 본문의 아이 번호면 400.
// 번호를 받지 않는 경로: 'own' — 답에 가람네의 것이 하나도 없어야 한다.
const PROBES = {
  'GET /api/kid/me': 'own', 'GET /api/kid/today': 'own',
  'POST /api/kid/grade': { body: { grade: 3 }, status: 409 }, // 자기 학년만 정할 수 있다(이미 정함)
  'POST /api/kid/report': { body: { date: DATE }, status: 200 },
  'POST /api/kid/door': { body: { result: 'open' }, status: 200 },
  'POST /api/kid/items/1/done': (a) => ({ path: `/api/kid/items/${a.noteItem}/done`, body: { date: DATE, note: '바꿈' } }),
  'POST /api/kid/items/1/undo': (a) => ({ path: `/api/kid/items/${a.noteItem}/undo`, body: { date: DATE } }),
  'POST /api/kid/items/1/photo': (a) => ({ path: `/api/kid/items/${a.photoItem}/photo?date=${DATE}`, raw: JPEG, headers: { 'Content-Type': 'image/jpeg' } }),
  'POST /api/kid/items/1/quiz': (a) => ({ path: `/api/kid/items/${a.quizItem}/quiz`, body: { date: DATE, no: 1, pick: 0 } }),
  'GET /api/photo/1': (a) => ({ path: `/api/photo/${a.photoItem}` }),

  'GET /api/parent/tasks': (a) => ({ path: `/api/parent/tasks?kid=${a.kidId}` }),
  'POST /api/parent/tasks': (a) => ({ body: { ...TASK, kid: a.kidId }, status: 400 }),
  'PUT /api/parent/tasks/1': (a) => ({ path: `/api/parent/tasks/${a.taskId}`, body: { ...TASK, title: '바꿈' } }),
  'DELETE /api/parent/tasks/1': (a) => ({ path: `/api/parent/tasks/${a.taskId}` }),
  'POST /api/parent/tasks/1/position': (a) => ({ path: `/api/parent/tasks/${a.pagesId}/position`, body: { start: 9 } }),
  'GET /api/parent/skips': (a) => ({ path: `/api/parent/skips?kid=${a.kidId}` }),
  'POST /api/parent/skips': (a) => ({ body: { kid: a.kidId, date: DATE }, status: 400 }),
  'DELETE /api/parent/skips/1': (a) => ({ path: `/api/parent/skips/${a.skipId}` }),
  'GET /api/parent/overview': 'own',
  'GET /api/parent/history': (a) => ({ path: `/api/parent/history?kid=${a.kidId}&month=2026-12` }),
  'POST /api/parent/days/reopen': (a) => ({ body: { kid: a.kidId, date: DATE }, status: 400 }),
  'POST /api/parent/items/1/done': (a) => ({ path: `/api/parent/items/${a.noteItem}/done`, body: {} }),
  'POST /api/parent/items/1/undo': (a) => ({ path: `/api/parent/items/${a.noteItem}/undo`, body: {} }),
  'GET /api/parent/settings': 'own',
  'PUT /api/parent/settings': { body: { vacationStart: '2026-12-01', vacationEnd: '2027-02-28', signupOpen: false }, status: 200 },
  'POST /api/parent/family-code/rotate': { body: {}, status: 200 },
  'GET /api/parent/auth-events': 'own',
  'POST /api/parent/mail/test': { body: {}, status: 200 },
  'PUT /api/parent/kids/1': (a) => ({ path: `/api/parent/kids/${a.kidId}`, body: { name: '다솜' } }),
  'DELETE /api/parent/kids/1': (a) => ({ path: `/api/parent/kids/${a.kidId}` }),
  'POST /api/parent/kids/1/password': (a) => ({ path: `/api/parent/kids/${a.kidId}/password`, body: { password: 'taken-over' } }),
  'PUT /api/parent/password': { body: { current: 'not-the-password', next: 'parent-pass-9' }, status: 401 },
  'PUT /api/parent/family': { body: { name: '다솜네' }, status: 200 },
  'POST /api/parent/family/delete': { body: { name: '가람네' }, status: 400 },
  'POST /api/parent/invite': { body: {}, status: 200 },
  'DELETE /api/parent/parents/1': (a) => ({ path: `/api/parent/parents/${a.parentId}` }),
  'POST /api/parent/parents/1/password': (a) => ({ path: `/api/parent/parents/${a.parentId}/password`, body: { password: 'taken-over-1' } }),
  'GET /api/parent/curriculum': (a) => ({ path: `/api/parent/curriculum?kid=${a.kidId}` }),
  'POST /api/parent/curriculum/apply': (a) => ({ body: { kid: a.kidId, courses: [{ courseId: '100007264', weekdays: [1] }] }, status: 400 }),
  'GET /api/parent/catalog': { path: '/api/parent/catalog?grade=3&subject=국어', status: 200 },
};

test('부모·아이의 모든 요청에서 다른 가정의 번호는 없는 것으로 답하고, 아무것도 바뀌지 않는다', async () => {
  const { env, a, b } = await twoHomes();
  const before = await rowsOf(env, a.id);
  const secrets = ['비밀가', '가람', 'garam', a.code, a.invite]; // 가람네의 이름, 아이디, 과제, 소감, 메일 주소, 코드
  const targets = ROUTES.filter((r) => ['kid', 'parent', 'either'].includes(r[2]));
  assert.deepEqual(Object.keys(PROBES).sort(), targets.map(([m, p]) => `${m} ${p}`).sort(), 'PROBES 와 경로 표가 다르다');
  for (const [method, route, who] of targets) {
    const name = `${method} ${route}`;
    const probe = PROBES[name];
    const { path = route, status = 404, ...extra } = typeof probe === 'function' ? probe(a) : probe === 'own' ? { status: 200 } : probe;
    const askers = { kid: [b.K], parent: [b.P], either: [b.K, b.P] }[who];
    for (const ask of askers) {
      const res = await ask(method, path, extra);
      assert.equal(res.status, status, name);
      const text = await res.text();
      for (const secret of secrets) assert.ok(!text.includes(secret), `${name} 답에 다른 가정의 "${secret}"`);
      assert.equal(await rowsOf(env, a.id), before, `${name} 뒤에 다른 가정의 자료가 바뀌었다`);
    }
  }
  // 가람네는 그대로 쓸 수 있다.
  assert.equal((await a.K('GET', `/api/photo/${a.photoItem}`)).status, 200);
  assert.equal((await a.P('GET', `/api/photo/${a.photoItem}`)).status, 200);
  assert.equal((await a.P('GET', '/api/parent/overview')).status, 200);
});

test('남의 번호와 없는 번호의 답이 똑같다(있는지 없는지도 알려 주지 않는다)', async () => {
  const { a, b } = await twoHomes();
  for (const [method, mine, none, extra] of [
    ['GET', `/api/parent/tasks?kid=${a.kidId}`, '/api/parent/tasks?kid=9999'],
    ['DELETE', `/api/parent/tasks/${a.taskId}`, '/api/parent/tasks/9999'],
    ['DELETE', `/api/parent/parents/${a.parentId}`, '/api/parent/parents/9999'],
    ['GET', `/api/photo/${a.photoItem}`, '/api/photo/9999'],
    ['POST', `/api/parent/items/${a.noteItem}/done`, '/api/parent/items/9999/done', { body: {} }],
  ]) {
    const x = await b.P(method, mine, extra); const y = await b.P(method, none, extra);
    assert.equal(x.status, y.status, mine);
    assert.deepEqual(await x.json(), await y.json(), mine);
  }
});

test('자기 과제에 다른 가정의 과제 번호를 섞어 쉬는 날을 만들 수 없다', async () => {
  const { env, a, b } = await twoHomes();
  const r = await b.P('POST', '/api/parent/skips', { body: { kid: b.kidId, date: DATE, taskId: a.taskId } });
  assert.equal(r.status, 400);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM skips WHERE task_id = ?').bind(a.taskId).first('n'), 0);
});

test('가정을 지우면 그 가정의 것만 모두 사라지고, 다른 가정은 그대로다', async () => {
  const { env, a, b } = await twoHomes();
  const other = await rowsOf(env, b.id);
  const mine = await env.DB.prepare('SELECT photo_key FROM day_items WHERE id = ?').bind(a.photoItem).first('photo_key');
  assert.ok(env.PHOTOS.map.has(mine));
  assert.equal((await a.P('POST', '/api/parent/family/delete', { body: { name: '나래네' } })).status, 400);
  const res = await a.P('POST', '/api/parent/family/delete', { body: { name: ' 가람네 ' } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Set-Cookie'), /Max-Age=0/);
  for (const table of ['parents', 'invites', 'kids', 'tasks', 'skips', 'days', 'day_items', 'quizzes', 'mail_log', 'sessions', 'auth_events']) {
    assert.equal(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE family_id = ?`).bind(a.id).first('n'), 0, table);
  }
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM families').first('n'), 1);
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE subject LIKE 'garam%'").first('n'), 0);
  assert.ok(!env.PHOTOS.map.has(mine));
  assert.equal(env.PHOTOS.map.size, 1);
  assert.equal(await rowsOf(env, b.id), other);
  assert.equal((await a.K('GET', '/api/kid/me')).status, 401);
  assert.equal((await a.P('GET', '/api/parent/overview')).status, 401);
  assert.equal((await b.K('GET', '/api/kid/today')).status, 200);
  await assert.rejects(loginParent(env, 'garam_mom'));
});
