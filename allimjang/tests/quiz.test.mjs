// 강의 뒤 퀴즈: 문제 받기, 답 내기, 도장과의 관계, 부모 화면의 점수, 지우기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, makeFamily, signupKid, addTask, kidIdOf, connectGmail } from './helpers/env.mjs';

const MON = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const TUE = new Date('2026-12-29T01:00:00Z');
const D1 = '2026-12-28'; const D2 = '2026-12-29';
const QUIZ_COURSE = { kind: 'ebs', title: '만점왕 국어 2-1', subject: '국어', proof: 'note', base_start: 1, per_day: 1, last_no: 56, course_id: '100006190' };
const NO_QUIZ = { ...QUIZ_COURSE, title: '겨울방학생활 2학년', course_id: '100006141' };

async function setup(tasks = [QUIZ_COURSE], { grade = 1 } = {}) {
  const env = makeEnv();
  const family = await makeFamily(env);
  const cookie = await signupKid(env, { familyCode: family.code });
  const kidId = await kidIdOf(env, 'garam');
  await env.DB.prepare('UPDATE kids SET grade = ? WHERE id = ?').bind(grade, kidId).run();
  const taskIds = []; for (const t of tasks) taskIds.push(await addTask(env, kidId, t));
  const K = (method, path, body, now = MON) => call(env, method, path, { cookie, body, now });
  const P = (method, path, body, now = MON) => call(env, method, path, { cookie: family.cookie, body, now });
  const items = async (now = MON) => (await (await K('GET', '/api/kid/today', undefined, now)).json()).items;
  const quiz = async (id, body = {}, now = MON, date = D1) => (await K('POST', `/api/kid/items/${id}/quiz`, { date, ...body }, now)).json();
  const done = (id, body = {}) => K('POST', `/api/kid/items/${id}/done`, { date: D1, ...body });
  const sheet = async () => JSON.parse(await env.DB.prepare('SELECT sheet FROM quizzes WHERE kid_id = ?').bind(kidId).first('sheet'));
  // right: 문제마다 맞힐지(true) 틀릴지(false)
  const solve = async (id, right = [true, true, true]) => {
    await quiz(id); const s = await sheet(); let last;
    for (const [no, ok] of right.entries()) last = await quiz(id, { no, pick: ok ? s[no].a : (s[no].a + 1) % s[no].c.length });
    return last;
  };
  const seen = async (now = MON, query = '') => (await (await P('GET', '/api/parent/overview' + query, undefined, now)).json()).kids[0];
  return { env, family, kidId, taskIds, K, P, items, quiz, done, sheet, solve, seen };
}
const codeOf = async (res) => [res.status, (await res.json()).error?.code];

test('퀴즈가 있는 강의에는 몇 문제인지와 몇 문제를 풀었는지가 오고, 다른 과제에는 오지 않는다', async () => {
  const { items } = await setup([QUIZ_COURSE, NO_QUIZ, { title: '일기 쓰기' }]);
  assert.deepEqual((await items()).map((i) => i.quiz), [{ total: 3, solved: 0, opened: false }, null, null]);
});

test('퀴즈를 열면 세 문제가 오고, 아직 안 푼 문제의 정답과 풀이는 보내지 않는다', async () => {
  const { items, quiz, sheet } = await setup();
  const [item] = await items();
  const res = await quiz(item.id);
  assert.equal(res.total, 3); assert.equal(res.solved, 0); assert.equal(res.score, null);
  for (const q of res.questions) assert.deepEqual(Object.keys(q).sort(), ['c', 'q']);
  const text = JSON.stringify(res);
  for (const s of await sheet()) assert.ok(!text.includes(s.w), '풀이가 미리 새어 나갔다');
});

test('띠그래프의 가린 수는 아이에게도 부모에게도 보내지 않는다', async () => {
  const { items, quiz, seen, env, kidId } = await setup([{ ...QUIZ_COURSE, title: '만점왕 수학 6-1', subject: '수학', course_id: '100007147' }], { grade: 5 });
  const [item] = await items();
  await quiz(item.id);
  const s = JSON.parse(await env.DB.prepare('SELECT sheet FROM quizzes WHERE kid_id = ?').bind(kidId).first('sheet'));
  s[0] = { q: '□ 안에 알맞은 수는?', f: 'band:축구=45,수영=?25,줄넘기=20,배드민턴=10', c: ['20', '25', '30', '75'], a: 1, w: '100 - 45 - 20 - 10 = 25' };
  await env.DB.prepare('UPDATE quizzes SET sheet = ? WHERE kid_id = ?').bind(JSON.stringify(s), kidId).run();
  const hidden = 'band:축구=45,수영=?,줄넘기=20,배드민턴=10';
  assert.equal((await quiz(item.id)).questions[0].f, hidden);
  await quiz(item.id, { no: 0, pick: 0 });
  assert.equal((await seen()).items[0].quiz.wrong[0].f, hidden, '부모 화면에서 그림을 다시 그릴 수 있다');
});

test('다시 열어도 같은 문제가 같은 차례로 나온다', async () => {
  const { items, quiz, env } = await setup();
  const [item] = await items();
  assert.deepEqual(await quiz(item.id), await quiz(item.id));
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM quizzes').first('n'), 1);
});

test('답을 내면 맞았는지와 정답과 풀이가 오고, 다 풀면 맞힌 수가 온다', async () => {
  const { items, quiz, sheet, env } = await setup();
  const [item] = await items();
  await quiz(item.id); const s = await sheet();
  const wrong = (s[0].a + 1) % s[0].c.length;
  const one = await quiz(item.id, { no: 0, pick: wrong });
  assert.equal(one.solved, 1); assert.equal(one.score, null);
  assert.deepEqual(one.questions[0], { q: s[0].q, c: s[0].c, pick: wrong, answer: s[0].a, why: s[0].w });
  assert.deepEqual(Object.keys(one.questions[1]).sort(), ['c', 'q']);
  await quiz(item.id, { no: 1, pick: s[1].a });
  const all = await quiz(item.id, { no: 2, pick: s[2].a });
  assert.equal(all.solved, 3); assert.equal(all.score, 2);
  assert.equal((await items())[0].quiz.solved, 3);
  assert.equal(await env.DB.prepare('SELECT done_at FROM quizzes').first('done_at'), MON.toISOString());
});

test('이미 푼 문제에 답을 다시 보내도 처음 고른 답이 남는다', async () => {
  const { items, quiz, sheet } = await setup();
  const [item] = await items();
  await quiz(item.id); const s = await sheet();
  const wrong = (s[0].a + 1) % s[0].c.length;
  await quiz(item.id, { no: 0, pick: wrong });
  const again = await quiz(item.id, { no: 0, pick: s[0].a });
  assert.equal(again.solved, 1); assert.equal(again.questions[0].pick, wrong);
});

// 이 모양의 문장을 처음 실행하기 바로 앞에 다른 기기의 요청(other)이 끝까지 끼어들게 한다.
function cutIn(env, pattern, other) {
  const db = env.DB; const prepare = db.prepare.bind(db); let waiting = true;
  db.prepare = (sql) => {
    const st = prepare(sql);
    if (!waiting || !pattern.test(sql)) return st;
    waiting = false;
    return { bind: (...args) => { const ready = st.bind(...args); return { run: async () => { await other(); return ready.run(); } }; } };
  };
  return () => assert.equal(waiting, false, '끼어드는 상황이 만들어졌다');
}

test('두 기기가 같은 문제에 동시에 답하면 먼저 저장된 답이 남고, 두 화면 모두 그 답을 본다', async () => {
  const { env, items, quiz } = await setup();
  const [item] = await items();
  await quiz(item.id);
  const happened = cutIn(env, /^UPDATE quizzes/, () => quiz(item.id, { no: 0, pick: 1 }));
  const late = await quiz(item.id, { no: 0, pick: 0 });
  happened();
  assert.equal(late.solved, 1); assert.equal(late.questions[0].pick, 1);
  assert.equal((await quiz(item.id)).questions[0].pick, 1);
});

test('두 기기가 동시에 열어도 먼저 저장된 문제를 함께 본다', async () => {
  const { env, items, quiz } = await setup();
  const [item] = await items();
  let first; const happened = cutIn(env, /INTO quizzes/, async () => { first = await quiz(item.id); });
  const late = await quiz(item.id);
  happened();
  assert.deepEqual(late, first);
  assert.deepEqual(await quiz(item.id), first);
});

test('없는 문제 번호, 건너뛴 번호, 없는 보기는 받지 않는다', async () => {
  const { items, K, quiz } = await setup();
  const [item] = await items();
  await quiz(item.id);
  for (const body of [{ no: 1, pick: 0 }, { no: 3, pick: 0 }, { no: -1, pick: 0 }, { no: 0, pick: 9 }, { no: 0, pick: -1 }, { no: 0, pick: '0' }, { no: 0 }, { pick: 0 }, { no: 0.5, pick: 0 }]) {
    assert.deepEqual(await codeOf(await K('POST', `/api/kid/items/${item.id}/quiz`, { date: D1, ...body })), [400, 'BAD_INPUT'], JSON.stringify(body));
  }
  assert.equal((await quiz(item.id)).solved, 0);
});

test('퀴즈를 다 풀기 전에는 도장을 찍을 수 없고, 다 풀면 틀렸어도 소감 없이 찍을 수 있다', async () => {
  const { items, quiz, done, solve } = await setup();
  const [item] = await items();
  assert.deepEqual(await codeOf(await done(item.id, { note: '재미있었어요' })), [409, 'QUIZ_REQUIRED']);
  await quiz(item.id, { no: 0, pick: 0 });
  assert.deepEqual(await codeOf(await done(item.id)), [409, 'QUIZ_REQUIRED']);
  assert.equal((await items())[0].done, false);
  await solve(item.id, [false, false, false]);
  assert.equal((await done(item.id)).status, 200);
  const [after] = await items();
  assert.equal(after.done, true); assert.equal(after.note, null);
});

test('퀴즈를 푼 뒤 소감을 적으면 함께 남는다', async () => {
  const { items, done, solve } = await setup();
  const [item] = await items();
  await solve(item.id);
  assert.equal((await done(item.id, { note: '재미있었어요' })).status, 200);
  assert.equal((await items())[0].note, '재미있었어요');
});

test('퀴즈가 없는 강의는 지금처럼 소감이 있어야 도장이 찍히고, 퀴즈를 열면 없다고 답한다', async () => {
  const { items, done, K } = await setup([NO_QUIZ]);
  const [item] = await items();
  assert.deepEqual(await codeOf(await K('POST', `/api/kid/items/${item.id}/quiz`, { date: D1 })), [404, 'NOT_FOUND']);
  assert.deepEqual(await codeOf(await done(item.id)), [400, 'PROOF_REQUIRED']);
  assert.equal((await done(item.id, { note: '재미있었어요' })).status, 200);
});

test('부모는 퀴즈와 상관없이 도장을 대신 찍을 수 있다', async () => {
  const { items, P } = await setup();
  const [item] = await items();
  assert.equal((await P('POST', `/api/parent/items/${item.id}/done`, {})).status, 200);
  assert.equal((await items())[0].done, true);
});

test('부모 화면에는 맞힌 수와 틀린 문제가 나오고, 아이의 오늘 화면에는 푼 수만 나온다', async () => {
  const { items, solve, sheet, seen, done } = await setup();
  const [item] = await items();
  assert.deepEqual((await seen()).items[0].quiz, { total: 3, solved: 0, score: 0, wrong: [] });
  await solve(item.id, [true, false, true]); const s = await sheet();
  await done(item.id);
  const { quiz } = (await seen()).items[0];
  assert.equal(quiz.solved, 3); assert.equal(quiz.score, 2);
  assert.deepEqual(quiz.wrong, [{ q: s[1].q, picked: s[1].c[(s[1].a + 1) % s[1].c.length], answer: s[1].c[s[1].a] }]);
  assert.deepEqual((await items())[0].quiz, { total: 3, solved: 3, opened: true });
  assert.equal((await seen(TUE, `?date=${D1}`)).items[0].quiz.score, 2, '지난 날에도 남아 있다');
});

test('과제를 다시 계산해 항목 번호가 바뀌어도 풀던 퀴즈가 이어진다', async () => {
  const { items, quiz, P, kidId } = await setup();
  const [item] = await items();
  await quiz(item.id);
  const jump = () => P('POST', '/api/parent/tasks', { kid: kidId, kind: 'plain', title: '줄넘기', subject: '', weekdays: [1], proof: 'check' });
  await jump();
  const opened = (await items()).find((i) => i.quiz);
  assert.notEqual(opened.id, item.id, '이 시험은 항목 번호가 바뀌는 경우를 본다');
  assert.deepEqual(opened.quiz, { total: 3, solved: 0, opened: true }, '한 문제도 안 풀었어도 열었던 퀴즈인 것을 안다');
  await quiz(opened.id, { no: 0, pick: 0 });
  await jump();
  assert.equal((await items()).find((i) => i.quiz).quiz.solved, 1);
});

test('안 한 강의가 다음 날 다시 나오면 새 퀴즈로 시작한다', async () => {
  const { items, quiz } = await setup();
  const [item] = await items();
  await quiz(item.id, { no: 0, pick: 0 });
  const [next] = await items(TUE);
  assert.equal(next.quiz.solved, 0);
  assert.equal((await quiz(next.id, {}, TUE, D2)).solved, 0);
});

test('아이가 도장을 취소하면 푼 퀴즈가 남고, 부모가 지우면 새 문제로 다시 푼다', async () => {
  const { items, solve, done, K, P, env } = await setup();
  const [item] = await items();
  await solve(item.id); await done(item.id);
  await K('POST', `/api/kid/items/${item.id}/undo`, { date: D1 });
  assert.equal((await items())[0].quiz.solved, 3);
  assert.equal((await done(item.id)).status, 200);
  await P('POST', `/api/parent/items/${item.id}/undo`, {});
  assert.equal((await items())[0].quiz.solved, 0);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM quizzes').first('n'), 0);
});

test('부모께 알린 뒤와 날짜가 바뀐 뒤에는 퀴즈 답을 받지 않는다', async () => {
  const { items, solve, done, K } = await setup();
  const [item] = await items();
  assert.deepEqual(await codeOf(await K('POST', `/api/kid/items/${item.id}/quiz`, { date: D1 }, TUE)), [409, 'DAY_CHANGED']);
  assert.deepEqual(await codeOf(await K('POST', `/api/kid/items/${item.id}/quiz`, { date: D2 }, TUE)), [409, 'DAY_CHANGED']);
  await solve(item.id); await done(item.id);
  assert.equal((await K('POST', '/api/kid/report', { date: D1 })).status, 200);
  assert.deepEqual(await codeOf(await K('POST', `/api/kid/items/${item.id}/quiz`, { date: D1 })), [409, 'DAY_LOCKED']);
});

test('같은 과제의 강좌를 바꾸면 앞 강좌의 퀴즈가 새 강좌에 붙지 않는다', async () => {
  const { items, solve, env, taskIds, P, kidId } = await setup();
  await solve((await items())[0].id);
  await env.DB.prepare("UPDATE tasks SET course_id = '100006191', title = '만점왕 수학 2-1' WHERE id = ?").bind(taskIds[0]).run();
  await P('POST', '/api/parent/tasks', { kid: kidId, kind: 'plain', title: '줄넘기', subject: '', weekdays: [1], proof: 'check' }); // 오늘 과제를 다시 계산하게 한다
  const now = (await items()).find((i) => i.quiz);
  assert.match(now.title, /수학/); assert.equal(now.quiz.solved, 0);
});

test('다 했다고 알렸을 때 나가는 메일에는 퀴즈 이야기가 없다', async () => {
  const { env, items, solve, done, sheet, K, P } = await setup();
  const sent = await connectGmail(env);
  assert.equal((await P('PUT', '/api/parent/settings', { mailTo: ['parent@test.invalid'] })).status, 200);
  const [item] = await items();
  await solve(item.id, [true, false, true]); await done(item.id);
  assert.equal((await K('POST', '/api/kid/report', { date: D1 })).status, 200);
  assert.equal(sent.length, 1);
  const { subject, text } = sent[0];
  assert.ok(text.includes('가람'), '메일 본문을 읽었다');
  for (const s of await sheet()) assert.ok(!text.includes(s.q.split('|').at(-1)));
  assert.doesNotMatch(subject + text, /퀴즈|점수|맞혔|3문제|2문제/);
});

test('이미 쓰고 있는 앱에도 퀴즈 표가 저절로 생기고, 다른 자료는 그대로다', async () => {
  const { env, items, quiz } = await setup();
  const [item] = await items();
  await env.DB.prepare('DROP TABLE quizzes').run(); // 이 기능이 생기기 전의 자료
  env.DB = env.DB.reopen(); // 새 코드가 배포되어 새 워커가 뜬 상황
  assert.equal((await quiz(item.id)).total, 3);
  assert.equal((await items())[0].id, item.id);
});
