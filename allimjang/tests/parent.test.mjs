import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX } from './helpers/smtp.mjs';
import { makeEnv, call, cookieOf, setupParent, signupKid, kidIdOf, connectGmail } from './helpers/env.mjs';

const MON = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const TUE = new Date('2026-12-29T01:00:00Z');
const D1 = '2026-12-28'; const D2 = '2026-12-29';

// 부모 한 명과 아이 둘(가람 5학년, 나래 1학년)이 있는 집
async function home() {
  const env = makeEnv();
  const parent = await setupParent(env);
  const garam = await signupKid(env, { loginId: 'garam', name: '가람' });
  const narae = await signupKid(env, { loginId: 'narae', name: '나래' });
  const gid = await kidIdOf(env, 'garam'); const nid = await kidIdOf(env, 'narae');
  await env.DB.prepare('UPDATE kids SET grade = 5 WHERE id = ?').bind(gid).run();
  await env.DB.prepare('UPDATE kids SET grade = 1 WHERE id = ?').bind(nid).run();
  const as = (cookie) => (method, path, body, now = MON) => call(env, method, path, { cookie, body, now });
  const P = as(parent); const G = as(garam); const N = as(narae);
  const pj = async (...a) => (await P(...a)).json();
  const gToday = async (now = MON) => (await G('GET', '/api/kid/today', undefined, now)).json();
  return { env, parent, garam, narae, gid, nid, P, G, N, pj, gToday };
}
const pagesTask = (kid) => ({ kid, kind: 'progress', title: '수학 문제집', subject: '수학', weekdays: [1, 2, 3, 4, 5], proof: 'check', unit: '쪽', start: 12, perDay: 4, lastNo: 30 });
const plainTask = (kid, over = {}) => ({ kid, kind: 'plain', title: '일기 쓰기', subject: '국어', weekdays: [1, 2, 3, 4, 5, 6, 7], proof: 'check', ...over });

test('부모 로그인 없이는 부모 API를 쓸 수 없다', async () => {
  const { env, garam } = await home();
  const paths = [['GET', '/api/parent/overview'], ['GET', '/api/parent/tasks?kid=1'], ['POST', '/api/parent/tasks'], ['GET', '/api/parent/settings'],
    ['PUT', '/api/parent/settings'], ['POST', '/api/parent/family-code/rotate'], ['DELETE', '/api/parent/kids/1'], ['GET', '/api/parent/auth-events'],
    ['POST', '/api/parent/items/1/done'], ['POST', '/api/parent/days/reopen'], ['GET', '/api/parent/history?kid=1&month=2026-12']];
  for (const [method, path] of paths) {
    for (const cookie of [undefined, garam]) {
      const r = await call(env, method, path, { cookie, body: method === 'GET' ? undefined : {} });
      assert.equal(r.status, 401, `${method} ${path}`);
    }
  }
});

test('과제를 만들면 아이의 오늘 화면에 바로 나타난다', async () => {
  const { P, pj, gid, gToday } = await home();
  await gToday(); // 아이가 먼저 오늘을 열어 둔 뒤
  const made = await P('POST', '/api/parent/tasks', pagesTask(gid));
  assert.equal(made.status, 200);
  await P('POST', '/api/parent/tasks', plainTask(gid));
  assert.deepEqual((await gToday()).items.map((i) => i.title), ['수학 문제집 12~15쪽', '일기 쓰기']);
  const { tasks } = await pj('GET', `/api/parent/tasks?kid=${gid}`);
  assert.deepEqual(tasks.map((t) => [t.title, t.kind, t.current, t.finished]), [['수학 문제집', 'progress', 12, false], ['일기 쓰기', 'plain', null, false]]);
  assert.deepEqual(tasks[0].weekdays, [1, 2, 3, 4, 5]);
  assert.equal(tasks[0].perDay, 4); assert.equal(tasks[0].lastNo, 30); assert.equal(tasks[0].unit, '쪽');
});

test('과제 입력 검증: 이름 60자 초과, 없는 요일, 하루 분량 0은 400이다', async () => {
  const { P, gid, pj } = await home();
  const bad = [
    { ...plainTask(gid), title: '가'.repeat(61) }, { ...plainTask(gid), title: '  ' }, { ...plainTask(gid), weekdays: [8] }, { ...plainTask(gid), weekdays: [] },
    { ...plainTask(gid), weekdays: '1,2' }, { ...plainTask(gid), proof: 'video' }, { ...plainTask(gid), kind: 'ebs' }, { ...plainTask(gid), kid: 9999 },
    { ...plainTask(gid), subject: '가'.repeat(11) }, { ...pagesTask(gid), perDay: 0 }, { ...pagesTask(gid), start: 0 }, { ...pagesTask(gid), lastNo: 5 },
    { ...pagesTask(gid), perDay: 2.5 }, { ...pagesTask(gid), unit: '가나다라마' },
  ];
  for (const body of bad) {
    const r = await P('POST', '/api/parent/tasks', body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 90));
    assert.equal((await r.json()).error.code, 'BAD_INPUT');
  }
  assert.deepEqual((await pj('GET', `/api/parent/tasks?kid=${gid}`)).tasks, []);
});

test('오늘 이미 도장 찍힌 항목은 과제를 고치거나 지워도 그대로 남는다', async () => {
  const { P, G, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  await P('POST', '/api/parent/tasks', plainTask(gid, { title: '줄넘기 100개', subject: '운동' }));
  await P('POST', '/api/parent/tasks', plainTask(gid, { title: '책 읽기', subject: '독서' }));
  const [a] = (await gToday()).items;
  await G('POST', `/api/kid/items/${a.id}/done`, { date: D1 });
  const { tasks } = await pj('GET', `/api/parent/tasks?kid=${gid}`);
  await P('PUT', `/api/parent/tasks/${tasks[0].id}`, { ...plainTask(gid), title: '일기 두 쪽 쓰기' });
  await P('PUT', `/api/parent/tasks/${tasks[1].id}`, { ...plainTask(gid), title: '줄넘기 200개', subject: '운동', proof: 'note' });
  assert.equal((await P('DELETE', `/api/parent/tasks/${tasks[2].id}`)).status, 200);
  const items = (await gToday()).items;
  assert.deepEqual(items.map((i) => [i.title, i.done, i.proof]), [['일기 쓰기', true, 'check'], ['줄넘기 200개', false, 'note']]);
  assert.deepEqual((await pj('GET', `/api/parent/tasks?kid=${gid}`)).tasks.map((t) => t.title), ['일기 두 쪽 쓰기', '줄넘기 200개']);
});

test('다른 아이의 과제 번호로 고치거나 없는 과제를 고치면 404다', async () => {
  const { P, gid } = await home();
  assert.equal((await P('PUT', '/api/parent/tasks/9999', plainTask(gid))).status, 404);
  assert.equal((await P('DELETE', '/api/parent/tasks/9999')).status, 404);
  assert.equal((await P('POST', '/api/parent/tasks/9999/position', { start: 3 })).status, 404);
});

test('부모가 지난 날 도장을 찍으면 오늘의 문제집 범위가 다음 쪽으로 바뀐다', async () => {
  const { P, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', pagesTask(gid));
  const [mon] = (await gToday(MON)).items; // 월요일: 12~15쪽, 하지 않음
  assert.deepEqual((await gToday(TUE)).items.map((i) => i.title), ['수학 문제집 12~15쪽']);
  const r = await P('POST', `/api/parent/items/${mon.id}/done`, {}, TUE);
  assert.equal(r.status, 200);
  assert.deepEqual((await gToday(TUE)).items.map((i) => i.title), ['수학 문제집 16~19쪽']);
  const over = await pj('GET', `/api/parent/overview?date=${D1}`, undefined, TUE);
  const item = over.kids.find((k) => k.id === gid).items[0];
  assert.equal(item.done, true); assert.equal(item.doneBy, 'parent');
  await P('POST', `/api/parent/items/${mon.id}/undo`, {}, TUE); // 다시 지우면 원래대로
  assert.deepEqual((await gToday(TUE)).items.map((i) => i.title), ['수학 문제집 12~15쪽']);
});

test('현재 쪽을 고치면 오늘 범위가 그 쪽부터 다시 잡힌다', async () => {
  const { P, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', pagesTask(gid));
  await gToday();
  const { tasks } = await pj('GET', `/api/parent/tasks?kid=${gid}`);
  const r = await P('POST', `/api/parent/tasks/${tasks[0].id}/position`, { start: 21 });
  assert.equal(r.status, 200);
  assert.deepEqual((await gToday()).items.map((i) => i.title), ['수학 문제집 21~24쪽']);
  assert.equal((await pj('GET', `/api/parent/tasks?kid=${gid}`)).tasks[0].current, 21);
  for (const start of [0, 31, 1.5, 'x']) assert.equal((await P('POST', `/api/parent/tasks/${tasks[0].id}/position`, { start })).status, 400, String(start));
});

test('다 푼 문제집은 다 풀었음으로 표시되고 배정에서 빠진다', async () => {
  const { P, G, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', { ...pagesTask(gid), start: 29, lastNo: 30 });
  const [it] = (await gToday()).items;
  assert.equal(it.title, '수학 문제집 29~30쪽');
  await G('POST', `/api/kid/items/${it.id}/done`, { date: D1 });
  assert.equal((await pj('GET', `/api/parent/tasks?kid=${gid}`)).tasks[0].finished, true);
  assert.deepEqual((await gToday(TUE)).items, []);
});

test('하루 쉬기를 넣으면 그날 과제가 빠지고, 지우면 돌아온다', async () => {
  const { P, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  await P('POST', '/api/parent/tasks', plainTask(gid, { title: '줄넘기' }));
  await gToday();
  const { tasks } = await pj('GET', `/api/parent/tasks?kid=${gid}`);
  assert.equal((await P('POST', '/api/parent/skips', { kid: gid, date: D1, taskId: tasks[1].id })).status, 200);
  assert.deepEqual((await gToday()).items.map((i) => i.title), ['일기 쓰기']);
  await P('POST', '/api/parent/skips', { kid: gid, date: D1 });
  await P('POST', '/api/parent/skips', { kid: gid, date: D1 }); // 두 번 넣어도 한 번
  assert.deepEqual((await gToday()).items, []);
  const skips = (await pj('GET', `/api/parent/skips?kid=${gid}`)).skips;
  assert.equal(skips.length, 2);
  for (const s of skips) await P('DELETE', `/api/parent/skips/${s.id}`);
  assert.equal((await gToday()).items.length, 2);
  assert.equal((await P('POST', '/api/parent/skips', { kid: gid, date: '2026-13-01' })).status, 400);
});

test('오늘 현황에는 두 아이의 진행과 소감이 함께 나온다', async () => {
  const { P, G, pj, gid, nid } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid, { proof: 'note', title: '책 읽기' }));
  await P('POST', '/api/parent/tasks', plainTask(nid));
  const mine = (await (await G('GET', '/api/kid/today')).json()).items[0];
  await G('POST', `/api/kid/items/${mine.id}/done`, { date: D1, note: '재미있었다' });
  const over = await pj('GET', '/api/parent/overview');
  assert.equal(over.date, D1);
  assert.deepEqual(over.kids.map((k) => [k.name, k.grade, k.done, k.total, k.status]), [['가람', 5, 1, 1, 'open'], ['나래', 1, 0, 1, 'open']]);
  assert.equal(over.kids[0].items[0].note, '재미있었다');
  assert.equal(over.kids[0].items[0].doneAt, MON.toISOString());
  assert.equal(over.kids[0].streak, 1);
  assert.equal(over.kids[1].items.length, 1); // 아이가 앱을 열지 않았어도 오늘 과제가 보인다
});

test('지난 날짜의 현황은 새로 만들지 않고, 앞날은 볼 수 없다', async () => {
  const { P, pj, gid, env } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  const past = await pj('GET', '/api/parent/overview?date=2026-12-20');
  assert.deepEqual(past.kids.map((k) => k.total), [0, 0]);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM days WHERE date = '2026-12-20'").first()).n, 0);
  assert.equal((await P('GET', '/api/parent/overview?date=2026-12-30')).status, 400);
  assert.equal((await P('GET', '/api/parent/overview?date=nope')).status, 400);
});

test('달력 기록에는 날짜별 과제 수와 끝낸 수, 알림 여부가 나온다', async () => {
  const { P, G, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  const [it] = (await gToday()).items;
  await G('POST', `/api/kid/items/${it.id}/done`, { date: D1 });
  await G('POST', '/api/kid/report', { date: D1 });
  await gToday(TUE);
  const h = await pj('GET', `/api/parent/history?kid=${gid}&month=2026-12`, undefined, TUE);
  assert.deepEqual(h.days, [{ date: D1, total: 1, done: 1, status: 'reported' }, { date: D2, total: 1, done: 0, status: 'open' }]);
  assert.equal((await P('GET', `/api/parent/history?kid=${gid}&month=2026-1`)).status, 400);
  assert.equal((await P('GET', '/api/parent/history?kid=9999&month=2026-12')).status, 404);
});

test('잠긴 날을 다시 풀면 아이가 다시 취소할 수 있다', async () => {
  const { P, G, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  const [it] = (await gToday()).items;
  await G('POST', `/api/kid/items/${it.id}/done`, { date: D1 });
  await G('POST', '/api/kid/report', { date: D1 });
  assert.equal((await G('POST', `/api/kid/items/${it.id}/undo`, { date: D1 })).status, 409);
  assert.equal((await P('POST', '/api/parent/days/reopen', { kid: gid, date: D1 })).status, 200);
  assert.equal((await gToday()).status, 'open');
  assert.equal((await G('POST', `/api/kid/items/${it.id}/undo`, { date: D1 })).status, 200);
});

test('부모는 잠긴 날의 도장도 고칠 수 있다', async () => {
  const { P, G, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  const [it] = (await gToday()).items;
  await G('POST', `/api/kid/items/${it.id}/done`, { date: D1 });
  await G('POST', '/api/kid/report', { date: D1 });
  assert.equal((await P('POST', `/api/parent/items/${it.id}/undo`, {})).status, 200);
  assert.equal((await gToday()).items[0].done, false);
  assert.equal((await P('POST', '/api/parent/items/99999/done', {})).status, 404);
});

test('설정을 읽고 고친다. 응답에 비밀번호 해시와 관리자의 지메일은 없다', async () => {
  const { P, pj, env } = await home();
  const before = await pj('GET', '/api/parent/settings');
  assert.equal(before.mailReady, false); assert.equal(before.familyName, '가람네'); assert.equal(before.isOwner, true);
  assert.deepEqual(before.parents.map((p) => [p.loginId, p.isOwner, p.isMe]), [['garam_mom', true, true]]);
  assert.equal(before.invite, null);
  assert.match(before.familyCode, /^[2-9A-HJ-NP-Z]{6}$/);
  assert.deepEqual(before.kids.map((k) => [k.name, k.loginId, k.grade]), [['가람', 'garam', 5], ['나래', 'narae', 1]]);
  const r = await P('PUT', '/api/parent/settings', {
    vacationStart: '2026-12-28', vacationEnd: '2027-02-28', mailTo: ['mom@test.invalid', 'dad@test.invalid'],
    mailEvening: false, eveningHour: 20, signupOpen: false,
  });
  assert.equal(r.status, 200);
  const after = await pj('GET', '/api/parent/settings');
  assert.equal(after.vacationStart, '2026-12-28'); assert.equal(after.vacationEnd, '2027-02-28');
  assert.deepEqual(after.mailTo, ['mom@test.invalid', 'dad@test.invalid']);
  assert.equal(after.mailEvening, false); assert.equal(after.mailDone, true);
  assert.equal(after.eveningHour, 20); assert.equal(after.notstartedHour, 14); assert.equal(after.signupOpen, false);
  // 지메일로 보낼 수 없는 주소(한글, 끼워 넣은 명령)는 저장할 때 알려 준다.
  for (const bad of ['엄마@test.invalid', 'mom@시험.invalid', 'a>b@test.invalid', 'mom@test']) assert.equal((await P('PUT', '/api/parent/settings', { mailTo: [bad] })).status, 400, bad);
  await connectGmail(env);
  const ready = await pj('GET', '/api/parent/settings');
  assert.equal(ready.mailReady, true);
  const text = JSON.stringify(ready);
  for (const secret of [BOX.user, BOX.pass, 'pbkdf2']) assert.ok(!text.includes(secret), secret);
});

test('설정 입력 검증', async () => {
  const { P } = await home();
  const bad = [{ vacationStart: '2026-02-30' }, { vacationStart: '2027-01-10', vacationEnd: '2027-01-01' }, { mailTo: ['not-an-email'] },
    { mailTo: 'mom@test.invalid' }, { mailTo: ['a@test.invalid', 'b@test.invalid', 'c@test.invalid'] },
    { eveningHour: 24 }, { notstartedHour: -1 }, { eveningHour: '19' }, { mailDone: 'yes' }, { signupOpen: 1 }];
  for (const body of bad) assert.equal((await P('PUT', '/api/parent/settings', body)).status, 400, JSON.stringify(body));
});

test('방학 기간을 바꾸면 기간 밖인 오늘의 과제가 사라진다', async () => {
  const { P, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  assert.equal((await gToday()).items.length, 1);
  await P('PUT', '/api/parent/settings', { vacationStart: '2027-01-04', vacationEnd: '2027-02-28' });
  assert.equal((await gToday()).items.length, 0);
  await P('PUT', '/api/parent/settings', { vacationStart: '', vacationEnd: '' });
  assert.equal((await gToday()).items.length, 1);
});

test('가족 코드를 바꾸면 옛 코드로는 가입할 수 없다', async () => {
  const { P, pj, env } = await home();
  const old = (await pj('GET', '/api/parent/settings')).familyCode;
  const { familyCode } = await pj('POST', '/api/parent/family-code/rotate', {});
  assert.notEqual(familyCode, old);
  const body = { loginId: 'dasom', password: 'pw12', name: '다솜' };
  assert.equal((await call(env, 'POST', '/api/kid/signup', { body: { ...body, familyCode: old } })).status, 403);
  assert.equal((await call(env, 'POST', '/api/kid/signup', { body: { ...body, familyCode } })).status, 200);
});

test('아이 이름과 학년을 고치고, 학년을 바꾸면 EBS 과제가 멈춘다', async () => {
  const { P, pj, gid, env, gToday } = await home();
  await env.DB.prepare(
    `INSERT INTO tasks (family_id, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
     VALUES (1, ?, 'ebs', '만점왕 국어 5-2', '국어', '1,2,3,4,5', 'note', '강', 1, 1, 50, '100007264', '2026-12-01T00:00:00.000Z', 1, 1, '2026-12-01T00:00:00.000Z')`,
  ).bind(gid).run();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  assert.equal((await gToday()).items.length, 2);
  assert.equal((await P('PUT', `/api/parent/kids/${gid}`, { name: '가람이' })).status, 200);
  assert.equal((await gToday()).items.length, 2); // 이름만 바꾸면 과제는 그대로
  assert.equal((await P('PUT', `/api/parent/kids/${gid}`, { grade: 6 })).status, 200);
  const t = await gToday();
  assert.equal(t.name, '가람이'); assert.equal(t.grade, 6);
  assert.deepEqual(t.items.map((i) => i.title), ['일기 쓰기']);
  assert.deepEqual((await pj('GET', `/api/parent/tasks?kid=${gid}`)).tasks.map((x) => x.kind), ['plain']);
  for (const body of [{ grade: 7 }, { name: '' }, { name: '가'.repeat(21) }, {}]) assert.equal((await P('PUT', `/api/parent/kids/${gid}`, body)).status, 400);
  assert.equal((await P('PUT', '/api/parent/kids/9999', { grade: 3 })).status, 404);
});

test('아이 비밀번호를 다시 정하면 그 아이의 기존 로그인이 풀린다', async () => {
  const { P, G, N, gid, env } = await home();
  assert.equal((await P('POST', `/api/parent/kids/${gid}/password`, { password: '123' })).status, 400);
  assert.equal((await P('POST', `/api/parent/kids/${gid}/password`, { password: 'new-pw' })).status, 200);
  assert.equal((await G('GET', '/api/kid/me')).status, 401);
  assert.equal((await N('GET', '/api/kid/me')).status, 200);
  assert.equal((await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'pw12' }, now: MON })).status, 401);
  assert.equal((await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'new-pw' }, now: MON })).status, 200);
});

test('아이 계정을 지우면 기록·사진·세션이 함께 지워진다', async () => {
  const { P, G, N, gid, nid, env, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid, { proof: 'photo' }));
  await P('POST', '/api/parent/tasks', plainTask(nid));
  await (await N('GET', '/api/kid/today')).json();
  const [it] = (await gToday()).items;
  await env.DB.prepare("INSERT INTO quizzes (family_id, kid_id, date, task_id, course, no_from, sheet, made_at) VALUES (1, ?, '2026-12-28', 1, '1', 1, '[]', '')").bind(gid).run();
  const jpeg = new Uint8Array(500); jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  const up = await call(env, 'POST', `/api/kid/items/${it.id}/photo?date=${D1}`, { cookie: await cookieFor(env, 'garam'), raw: jpeg, headers: { 'Content-Type': 'image/jpeg' }, now: MON });
  assert.equal(up.status, 200);
  assert.equal(env.PHOTOS.map.size, 1);
  assert.equal((await P('DELETE', `/api/parent/kids/${gid}`)).status, 200);
  assert.equal(env.PHOTOS.map.size, 0);
  for (const table of ['kids', 'tasks', 'days', 'day_items', 'quizzes', 'sessions']) {
    const col = table === 'kids' ? 'id' : 'kid_id';
    assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`).bind(gid).first()).n, 0, table);
  }
  assert.equal((await G('GET', '/api/kid/me')).status, 401);
  // 접속 기록에 남은 아이디도 함께 지운다. 다른 아이의 기록은 그대로다.
  const eventsOf = async (subject) => (await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_events WHERE subject = ?').bind(subject).first()).n;
  assert.equal(await eventsOf('garam'), 0);
  assert.ok((await eventsOf('narae')) > 0);
  assert.equal((await N('GET', '/api/kid/today')).status, 200); // 다른 아이는 그대로
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM day_items WHERE kid_id = ?').bind(nid).first()).n, 1);
});
async function cookieFor(env, loginId) {
  const r = await call(env, 'POST', '/api/kid/login', { body: { loginId, password: 'pw12' }, now: MON });
  return cookieOf(r);
}

test('부모 비밀번호를 바꾸려면 현재 비밀번호가 맞아야 하고, 바꾸면 다른 부모 로그인이 풀린다', async () => {
  const { P, env } = await home();
  const other = cookieOf(await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'parent-pass-1' }, now: MON }));
  assert.equal((await P('PUT', '/api/parent/password', { current: 'wrong-pass-9', next: 'parent-pass-2' })).status, 401);
  assert.equal((await P('PUT', '/api/parent/password', { current: 'parent-pass-1', next: 'short' })).status, 400);
  const ok = await P('PUT', '/api/parent/password', { current: 'parent-pass-1', next: 'parent-pass-2' });
  assert.equal(ok.status, 200);
  const mine = cookieOf(ok);
  assert.equal((await call(env, 'GET', '/api/parent/settings', { cookie: mine, now: MON })).status, 200); // 바꾼 사람은 계속 로그인
  assert.equal((await call(env, 'GET', '/api/parent/settings', { cookie: other, now: MON })).status, 401);
  assert.equal((await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'parent-pass-1' }, now: MON })).status, 401);
  assert.equal((await call(env, 'POST', '/api/parent/login', { body: { loginId: 'garam_mom', password: 'parent-pass-2' }, now: MON })).status, 200);
});

test('접속 기록은 최근 것부터 50건까지 나온다', async () => {
  const { pj, env } = await home();
  await call(env, 'POST', '/api/kid/login', { body: { loginId: 'garam', password: 'wrong' }, now: TUE });
  const { events } = await pj('GET', '/api/parent/auth-events', undefined, TUE);
  assert.deepEqual(Object.keys(events[0]).sort(), ['at', 'device', 'ipPrefix', 'kind', 'ok', 'subject']);
  assert.deepEqual([events[0].kind, events[0].subject, events[0].ok], ['kid_login', 'garam', false]);
  assert.ok(events.length >= 4 && events.length <= 50);
});

test('부모가 먼저 학년을 넣어도 그 학년의 EBS 강의가 자동으로 배정된다', async () => {
  const { env, P, pj } = await home();
  const dasom = await signupKid(env, { loginId: 'dasom', name: '다솜' });
  const did = await kidIdOf(env, 'dasom');
  const saved = await pj('PUT', `/api/parent/kids/${did}`, { grade: 1 });
  assert.equal(saved.ebsAssigned, 3);
  const { tasks } = await pj('GET', `/api/parent/tasks?kid=${did}`);
  assert.deepEqual(tasks.map((t) => t.kind), ['ebs', 'ebs', 'ebs']);
  const day = await (await call(env, 'GET', '/api/kid/today', { cookie: dasom, now: MON })).json();
  assert.ok(day.items.length >= 1); // 아이는 학년을 고르지 않아도 바로 오늘 과제를 본다
  // 이미 학년이 있던 아이의 학년을 바꿀 때는 자동으로 넣지 않는다(부모가 EBS 탭에서 확인).
  const changed = await pj('PUT', `/api/parent/kids/${did}`, { grade: 2 });
  assert.equal(changed.ebsAssigned, 0);
  assert.equal(changed.gradeChanged, true);
  assert.equal((await P('GET', `/api/parent/tasks?kid=${did}`).then((r) => r.json())).tasks.length, 0);
});

test('알린 날에 부모가 도장을 지우면 잠금도 함께 풀려 아이가 다시 찍을 수 있다', async () => {
  const { env, P, G, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  const [it] = (await gToday()).items;
  await G('POST', `/api/kid/items/${it.id}/done`, { date: D1 });
  assert.equal((await G('POST', '/api/kid/report', { date: D1 })).status, 200);
  const undone = await pj('POST', `/api/parent/items/${it.id}/undo`, {});
  assert.equal(undone.reopened, true);
  assert.equal((await env.DB.prepare('SELECT status FROM days WHERE kid_id = ? AND date = ?').bind(gid, D1).first()).status, 'open');
  const [again] = (await gToday()).items;
  assert.equal((await G('POST', `/api/kid/items/${again.id}/done`, { date: D1 })).status, 200);
  // 알리지 않은 날에 지울 때는 풀 잠금이 없다.
  const second = await pj('POST', `/api/parent/items/${again.id}/undo`, {});
  assert.equal(second.reopened, false);
});

test('부모가 지운 과제의 도장을 아이가 취소하면 그 과제는 오늘 목록에서 사라진다', async () => {
  const { P, G, pj, gid, gToday } = await home();
  await P('POST', '/api/parent/tasks', plainTask(gid));
  const jump = await pj('POST', '/api/parent/tasks', plainTask(gid, { title: '줄넘기', subject: '' }));
  const first = (await gToday()).items;
  const rope = first.find((i) => i.title === '줄넘기');
  await G('POST', `/api/kid/items/${rope.id}/done`, { date: D1 });
  assert.equal((await P('DELETE', `/api/parent/tasks/${jump.task.id}`)).status, 200);
  assert.ok((await gToday()).items.some((i) => i.title === '줄넘기')); // 찍힌 도장은 남는다
  assert.equal((await G('POST', `/api/kid/items/${rope.id}/undo`, { date: D1 })).status, 200);
  const after = (await gToday()).items;
  assert.deepEqual(after.map((i) => i.title), ['일기 쓰기']);
  await G('POST', `/api/kid/items/${after[0].id}/done`, { date: D1 });
  assert.equal((await G('POST', '/api/kid/report', { date: D1 })).status, 200);
});
