import { test } from 'node:test';
import assert from 'node:assert/strict';
import { targetTerm, proposeCurriculum, defaultPlan, applyCurriculum } from '../src/curriculum.js';
import { runSchedule } from '../src/cron.js';
import catalog from '../src/data/ebs-catalog.js';
import rules from '../src/data/ebs-rules.js';
import { makeEnv, call, setupParent, signupKid, kidIdOf } from './helpers/env.mjs';

const WEEK = [1, 2, 3, 4, 5];
const MON = new Date('2026-12-28T01:00:00Z'); // 한국 12월 28일(월) 10시
const TUE = new Date('2026-12-29T01:00:00Z');
const count = (p, subject) => p.slots.filter((x) => x.subject === subject).length;
const propose = (over) => proposeCurriculum({ grade: 5, direction: 'review', month: 12, weekdays: WEEK, catalog, rules, ...over });

test('목표 학기: 겨울 복습은 그 학년 2학기, 예습은 다음 학년 1학기', () => {
  assert.deepEqual(targetTerm(5, 'review', 12), { grade: 5, semester: 2 });
  assert.deepEqual(targetTerm(5, 'preview', 1), { grade: 6, semester: 1 });
  assert.deepEqual(targetTerm(1, 'preview', 12), { grade: 2, semester: 1 });
  assert.deepEqual(targetTerm(6, 'preview', 2), { grade: 6, semester: 2 }); // 6학년은 복습으로 대체
  assert.deepEqual(targetTerm(3, 'review', 7), { grade: 3, semester: 1 });
  assert.deepEqual(targetTerm(3, 'preview', 8), { grade: 3, semester: 2 });
});

test('학기 중에 시작해도 다가오는 방학의 규칙을 따른다: 3~6월은 여름, 9~11월은 겨울', () => {
  for (const month of [3, 4, 5, 6]) {
    assert.deepEqual(targetTerm(3, 'preview', month), { grade: 3, semester: 2 }, `${month}월 예습`); // 4월의 3학년에게 4학년 것을 주지 않는다
    assert.deepEqual(targetTerm(3, 'review', month), { grade: 3, semester: 1 }, `${month}월 복습`);
  }
  for (const month of [9, 10, 11]) {
    assert.deepEqual(targetTerm(3, 'preview', month), { grade: 4, semester: 1 }, `${month}월 예습`);
    assert.deepEqual(targetTerm(3, 'review', month), { grade: 3, semester: 2 }, `${month}월 복습`);
  }
});

test('겨울방학의 1학년 예습은 모두 2학년 과정이다(방학생활까지)', () => {
  for (const month of [12, 1, 2]) {
    const p = propose({ grade: 1, direction: 'preview', month });
    assert.deepEqual(p.courses.map((c) => c.title), ['만점왕 국어 2-1', '만점왕 수학 2-1', '겨울방학생활 2학년']);
    assert.ok(p.courses.every((c) => c.grade === 2));
  }
  const summer = propose({ grade: 1, direction: 'preview', month: 8 });
  assert.deepEqual(summer.courses.map((c) => c.title), ['만점왕 국어 1-2', '만점왕 수학 1-2', '여름방학생활 1학년']); // 여름에는 같은 학년의 다음 학기
});

test('5학년 기본 제안은 하루 5개: 다섯 과목을 매일 한 편씩 본다', () => {
  const p = propose();
  assert.equal(p.perDay, 5);
  assert.deepEqual(['국어', '수학', '영어', '사회', '과학'].map((s) => count(p, s)), [5, 5, 5, 5, 5]);
  for (const d of WEEK) {
    const day = p.slots.filter((x) => x.weekday === d);
    assert.equal(day.length, 5, `${d}요일 ${day.length}개`);
    assert.equal(new Set(day.map((x) => x.subject)).size, day.length);
  }
  assert.ok(p.courses.every((c) => c.grade === 5 && c.semester !== 1));
  assert.deepEqual(p.courses.filter((c) => c.subject !== '영어').map((c) => c.title).sort(),
    ['만점왕 과학 5-2', '만점왕 국어 5-2', '만점왕 사회 5-2', '만점왕 수학 5-2']);
  assert.ok(p.slots.every((s) => p.courses.some((c) => c.courseId === s.courseId)));
});

test('3학년 기본 제안은 하루 4개: 국어·수학은 매일, 영어 4번, 사회·과학 3번', () => {
  const p = propose({ grade: 3 });
  assert.equal(p.perDay, 4);
  assert.deepEqual(['국어', '수학', '영어', '사회', '과학'].map((s) => count(p, s)), [5, 5, 4, 3, 3]);
  for (const d of WEEK) assert.equal(p.slots.filter((x) => x.weekday === d).length, 4, `${d}요일`);
});

test('하루 강의 수를 주면 그만큼만 넣는다. 과목 수보다 많이 줄 수는 없다', () => {
  const two = propose({ perDay: 2 });
  assert.equal(two.perDay, 2);
  assert.deepEqual(['국어', '수학', '영어', '사회', '과학'].map((s) => count(two, s)), [3, 3, 2, 1, 1]);
  for (const d of WEEK) assert.equal(two.slots.filter((x) => x.weekday === d).length, 2, `${d}요일`);
  const one = propose({ grade: 1, perDay: 1 });
  assert.deepEqual(['국어', '수학', '방학생활'].map((s) => count(one, s)), [2, 2, 1]);
  const many = propose({ grade: 1, perDay: 6 });
  assert.equal(many.perDay, 3);
  assert.equal(many.slots.length, 15);
  assert.equal(propose({ perDay: 9 }).perDay, 5);
});

test('어느 학년, 하루 몇 개, 어느 요일이든 하루 개수를 꽉 채우고 같은 과목을 하루에 두 번 넣지 않는다', () => {
  for (const grade of [1, 2, 3, 4, 5, 6]) {
    for (const weekdays of [WEEK, [1, 3, 5], [2, 4], [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6, 7], [6, 7], [7]]) {
      for (const perDay of [1, 2, 3, 4, 5]) {
        const p = propose({ grade, weekdays, perDay });
        for (const d of weekdays) {
          const day = p.slots.filter((x) => x.weekday === d);
          const want = d >= 6 ? p.weekendPerDay : p.perDay;
          assert.equal(day.length, want, `${grade}학년 ${weekdays} 하루 ${perDay}개: ${d}요일 ${day.length}개`);
          assert.equal(new Set(day.map((x) => x.subject)).size, day.length);
        }
      }
    }
  }
});

test('주말에도 강의가 있고, 평일의 절반(올림)으로 줄어든다', () => {
  const ALL = [1, 2, 3, 4, 5, 6, 7];
  for (const [grade, weekday, weekend] of [[1, 3, 2], [2, 3, 2], [3, 4, 2], [4, 4, 2], [5, 5, 3], [6, 5, 3]]) {
    const p = propose({ grade, weekdays: ALL });
    assert.deepEqual([p.perDay, p.weekendPerDay], [weekday, weekend], `${grade}학년`);
    for (const d of ALL) assert.equal(p.slots.filter((x) => x.weekday === d).length, d >= 6 ? weekend : weekday, `${grade}학년 ${d}요일`);
  }
  // 주말 개수를 따로 정할 수 있다. 평일보다 많게 정해도 과목 수까지만 들어간다.
  const own = propose({ grade: 5, weekdays: ALL, perDay: 4, weekendPerDay: 1 });
  assert.deepEqual([own.perDay, own.weekendPerDay], [4, 1]);
  for (const d of [6, 7]) assert.equal(own.slots.filter((x) => x.weekday === d).length, 1);
  assert.equal(propose({ grade: 1, weekdays: ALL, weekendPerDay: 9 }).weekendPerDay, 3);
});

test('1학년 기본 제안은 하루 3개: 국어·수학·방학생활을 매일 보고 영어는 없다', () => {
  const p = propose({ grade: 1 });
  assert.equal(p.perDay, 3);
  assert.deepEqual(['국어', '수학', '방학생활', '영어', '사회', '과학'].map((s) => count(p, s)), [5, 5, 5, 0, 0, 0]);
  assert.ok(p.courses.find((c) => c.subject === '방학생활').title.includes('겨울'), '겨울에는 겨울방학생활');
  assert.ok(propose({ grade: 1, month: 8 }).courses.find((c) => c.subject === '방학생활').title.includes('여름'), '여름에는 여름방학생활');
  for (const d of WEEK) assert.equal(p.slots.filter((x) => x.weekday === d).length, 3);
});

test('6학년 예습은 복습으로 바뀐다', () => {
  const p = propose({ grade: 6, direction: 'preview' });
  assert.ok(p.courses.every((c) => c.grade === 6 && c.semester !== 1));
  assert.ok(p.courses.some((c) => c.title === '만점왕 국어 6-2'));
});

test('5학년 예습은 6학년 1학기 강좌를 고른다', () => {
  const p = propose({ direction: 'preview' });
  assert.ok(p.courses.some((c) => c.title === '만점왕 수학 6-1'));
  assert.ok(p.courses.every((c) => c.semester !== 2));
});

test('요일을 3개만 주면 그 요일에만 넣는다', () => {
  const p = propose({ weekdays: [1, 3, 5] });
  assert.equal(p.slots.length, 15);
  assert.ok(p.slots.every((s) => [1, 3, 5].includes(s.weekday)));
  for (const subject of ['국어', '수학', '영어', '사회', '과학']) assert.equal(count(p, subject), 3, subject);
  const one = propose({ weekdays: [3], perDay: 2 });
  assert.deepEqual(one.slots.map((s) => s.subject), ['국어', '수학']);
  assert.deepEqual(propose({ weekdays: [] }), { term: { grade: 5, semester: 2 }, courses: [], slots: [], perDay: 5, weekendPerDay: 3, maxPerDay: 5 });
});

test('1~6학년 모두 제안이 비지 않고, 빼기로 한 강좌는 들어가지 않는다', () => {
  for (const grade of [1, 2, 3, 4, 5, 6]) for (const direction of ['review', 'preview']) for (const month of [1, 8]) {
    const p = propose({ grade, direction, month });
    assert.ok(p.slots.length >= 5, `${grade}학년 ${direction} ${month}월: ${p.slots.length}`);
    for (const c of p.courses) assert.ok(!rules.exclude.some((w) => c.title.includes(w)), c.title);
  }
});

// 아이가 강의를 끝낸다: 퀴즈가 있으면 풀고 도장을 찍는다.
async function finish(K, itemId, date) {
  for (const no of [0, 1, 2]) await K('POST', `/api/kid/items/${itemId}/quiz`, { date, no, pick: 0 });
  assert.equal((await K('POST', `/api/kid/items/${itemId}/done`, { date, note: '재미있었다' })).status, 200);
}

// ----- 경로 -----
async function home() {
  const env = makeEnv();
  const parent = await setupParent(env);
  const kid = await signupKid(env);
  const kidId = await kidIdOf(env, 'garam');
  const P = (method, path, body, now = MON) => call(env, method, path, { cookie: parent, body, now });
  const K = (method, path, body, now = MON) => call(env, method, path, { cookie: kid, body, now });
  const today = async (now = MON) => (await K('GET', '/api/kid/today', undefined, now)).json();
  return { env, kidId, P, K, today };
}

test('학년을 넣으면 EBS 과제가 만들어지고 다음 배정일에 1강이 나온다', async () => {
  const { K, P, today, kidId } = await home();
  assert.equal((await K('POST', '/api/kid/grade', { grade: 5 })).status, 200);
  const t = await today();
  assert.equal(t.items.length, 5); // 5학년은 하루 5개
  for (const item of t.items) {
    assert.match(item.title, / 1강$/);
    assert.equal(item.kind, 'ebs'); assert.equal(item.proof, 'note');
    assert.match(item.link, /^https:\/\/primary\.ebs\.co\.kr\/course\/view\?courseId=\d+$/);
  }
  const { tasks } = await (await P('GET', `/api/parent/tasks?kid=${kidId}`)).json();
  assert.equal(tasks.length, 5); // 국어·수학·사회·과학·영어 강좌 하나씩
  assert.ok(tasks.every((x) => x.kind === 'ebs' && x.unit === '강' && x.perDay === 1 && x.current === 1));
  assert.deepEqual(tasks.find((x) => x.title === '만점왕 국어 6-1').weekdays, [1, 2, 3, 4, 5, 6, 7]); // 겨울방학이라 다음 학년 과정, 주말에도 한다
  const saturday = await (await P('GET', '/api/parent/overview', undefined, new Date('2027-01-02T01:00:00Z'))).json();
  assert.equal(saturday.kids[0].total, 3); // 토요일은 줄여서 3개
  // 도장을 찍으면 다음 배정일에 2강이 나온다.
  const first = t.items[0];
  await finish(K, first.id, t.date);
  const cur = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  assert.equal(cur.current.find((c) => first.title.startsWith(c.title)).done, 1);
});

test('겨울방학에 1학년을 고르면 2학년 과정이 바로 배정된다', async () => {
  const { K, P, today, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 1 });
  assert.deepEqual((await today()).items.map((i) => i.title), ['만점왕 국어 2-1 1강', '만점왕 수학 2-1 1강', '겨울방학생활 2학년 1강']);
  const cur = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  assert.equal(cur.grade, 1); // 아이의 학년은 그대로다
  assert.deepEqual(cur.terms, { preview: { grade: 2, semester: 1 }, review: { grade: 1, semester: 2 } });
  assert.deepEqual(cur.proposal.courses.map((c) => c.title), ['만점왕 국어 2-1', '만점왕 수학 2-1', '겨울방학생활 2학년']); // 방향을 고르지 않으면 예습이다
  const review = await (await P('GET', `/api/parent/curriculum?kid=${kidId}&direction=review`)).json();
  assert.deepEqual(review.proposal.courses.map((c) => c.title), ['만점왕 국어 1-2', '만점왕 수학 1-2', '겨울방학생활 1학년']); // 복습도 고를 수 있다
});

test('학년은 아이가 한 번만 넣을 수 있다', async () => {
  const { K, P, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 1 });
  const again = await K('POST', '/api/kid/grade', { grade: 5 });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, 'GRADE_SET');
  const { tasks } = await (await P('GET', `/api/parent/tasks?kid=${kidId}`)).json();
  assert.deepEqual(tasks.map((x) => x.subject).sort(), ['국어', '방학생활', '수학']); // 1학년 제안 그대로
});

test('부모가 학년을 바꾸면 기존 EBS 과제가 멈추고, 새 제안은 적용을 눌러야 들어간다', async () => {
  const { K, P, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 5 });
  await P('PUT', `/api/parent/kids/${kidId}`, { grade: 6 });
  const tasksNow = async () => (await (await P('GET', `/api/parent/tasks?kid=${kidId}`)).json()).tasks;
  assert.deepEqual(await tasksNow(), []);
  const cur = await (await P('GET', `/api/parent/curriculum?kid=${kidId}&direction=review&weekdays=1,2,3,4,5`)).json();
  assert.deepEqual(cur.current, []);
  assert.equal(cur.grade, 6);
  assert.ok(cur.proposal.courses.every((c) => c.grade === 6));
  assert.deepEqual(await tasksNow(), []); // 제안을 보기만 해서는 들어가지 않는다
  const slots = cur.proposal.slots.map(({ weekday, courseId }) => ({ weekday, courseId }));
  assert.equal((await P('POST', '/api/parent/curriculum/apply', { kid: kidId, slots })).status, 200);
  assert.equal((await tasksNow()).length, cur.proposal.courses.length);
});

test('다시 적용해도 이어 가는 강좌의 진도는 그대로다', async () => {
  const { K, P, today, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 5 });
  const t = await today();
  await finish(K, t.items[0].id, t.date);
  const before = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  const kept = before.current.find((c) => c.done === 1);
  // 그 강좌만 화·목으로 옮기고 나머지는 뺀다.
  const res = await P('POST', '/api/parent/curriculum/apply', { kid: kidId, slots: [{ weekday: 2, courseId: kept.courseId }, { weekday: 4, courseId: kept.courseId }] });
  assert.equal(res.status, 200);
  const after = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  assert.deepEqual(after.current.map((c) => [c.courseId, c.weekdays, c.done]), [[kept.courseId, [2, 4], 1]]);
  assert.match((await today(TUE)).items[0].title, / 2강$/);
});

test('적용할 강좌 번호가 목록에 없으면 거절한다', async () => {
  const { K, P, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 5 });
  const bad = [
    { kid: kidId, slots: [{ weekday: 1, courseId: '999' }] }, { kid: kidId, slots: [{ weekday: 8, courseId: '100007264' }] },
    { kid: kidId, slots: 'x' }, { kid: 9999, slots: [] }, { kid: kidId, slots: Array(71).fill({ weekday: 1, courseId: '100007264' }) },
    { kid: kidId, slots: [{ weekday: 1, courseId: 100007264 }] },
  ];
  for (const body of bad) {
    const r = await P('POST', '/api/parent/curriculum/apply', body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
  }
  const { tasks } = await (await P('GET', `/api/parent/tasks?kid=${kidId}`)).json();
  assert.equal(tasks.length, 5); // 거절되면 기존 과제는 그대로
});

test('강좌 목록을 학년과 과목으로 찾는다. 부모만 볼 수 있다', async () => {
  const { K, P } = await home();
  const r = await (await P('GET', '/api/parent/catalog?grade=1&subject=영어')).json();
  assert.ok(r.courses.length > 10);
  assert.ok(r.courses.every((c) => c.grade === 1 && c.subject === '영어'));
  assert.deepEqual(Object.keys(r.courses[0]).sort(), ['complete', 'courseId', 'grade', 'lectures', 'semester', 'series', 'subject', 'title']);
  assert.equal((await P('GET', '/api/parent/catalog?grade=9&subject=영어')).status, 400);
  assert.equal((await K('GET', '/api/parent/catalog?grade=1&subject=영어')).status, 401);
  assert.equal((await K('GET', '/api/parent/curriculum?kid=1')).status, 401);
  assert.equal((await K('POST', '/api/parent/curriculum/apply', { kid: 1, slots: [] })).status, 401);
});

test('멈췄던 강좌를 다시 적용하면 진도가 이어진다(학년을 잘못 바꿨다가 되돌린 경우)', async () => {
  const { K, P, today, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 5 });
  const t = await today();
  await finish(K, t.items[0].id, t.date);
  const before = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  const kept = before.current.find((c) => c.done === 1);
  await P('PUT', `/api/parent/kids/${kidId}`, { grade: 4 });
  await P('PUT', `/api/parent/kids/${kidId}`, { grade: 5 });
  const cur = await (await P('GET', `/api/parent/curriculum?kid=${kidId}&weekdays=1,2,3,4,5`)).json();
  assert.deepEqual(cur.current, []);
  const slots = cur.proposal.slots.map(({ weekday, courseId }) => ({ weekday, courseId }));
  assert.equal((await P('POST', '/api/parent/curriculum/apply', { kid: kidId, slots })).status, 200);
  const after = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  assert.equal(after.current.find((c) => c.courseId === kept.courseId).done, 1);
  assert.equal(after.current.length, cur.proposal.courses.length); // 같은 강좌가 두 벌 생기지 않는다
  const all = await env_tasks(P, kidId);
  assert.equal(new Set(all.map((x) => x.title)).size, all.length);
});

async function env_tasks(P, kidId) { return (await (await P('GET', `/api/parent/tasks?kid=${kidId}`)).json()).tasks; }

test('60자에서 잘린 강좌 이름은 끝에 빈칸을 남기지 않는다', async () => {
  const { P, kidId } = await home();
  const long = catalog.find((c) => c.title.length > 60 && /\s$/.test(c.title.slice(0, 60)));
  assert.ok(long, '목록에 60자에서 빈칸으로 끝나는 긴 이름이 있어야 한다');
  await P('PUT', `/api/parent/kids/${kidId}`, { grade: long.grade });
  assert.equal((await P('POST', '/api/parent/curriculum/apply', { kid: kidId, slots: [{ weekday: 1, courseId: long.courseId }] })).status, 200);
  const [task] = await env_tasks(P, kidId);
  assert.equal(task.title, task.title.trim());
  assert.ok(task.title.length <= 60);
});

test('부모가 하루 강의 수를 골라 제안을 받는다. 범위를 벗어나면 거절한다', async () => {
  const { K, P, kidId } = await home();
  await K('POST', '/api/kid/grade', { grade: 5 });
  const base = await (await P('GET', `/api/parent/curriculum?kid=${kidId}`)).json();
  assert.equal(base.proposal.perDay, 5);
  assert.equal(base.proposal.maxPerDay, 5);
  assert.equal(base.proposal.weekendPerDay, 3);
  assert.equal(base.proposal.slots.length, 31); // 평일 5개씩, 토·일 3개씩
  const light = await (await P('GET', `/api/parent/curriculum?kid=${kidId}&perDay=3`)).json();
  assert.equal(light.proposal.perDay, 3);
  assert.equal(light.proposal.slots.length, 19); // 평일 3개씩, 토·일 2개씩
  const free = await (await P('GET', `/api/parent/curriculum?kid=${kidId}&perDay=3&weekendPerDay=1`)).json();
  assert.equal(free.proposal.slots.length, 17);
  assert.equal((await P('GET', `/api/parent/curriculum?kid=${kidId}&weekendPerDay=x`)).status, 400);
  for (const bad of ['0', '7', 'abc', '2.5']) assert.equal((await P('GET', `/api/parent/curriculum?kid=${kidId}&perDay=${bad}`)).status, 400, bad);
});

// ----- 처음 기본값(지난 학기 복습)으로 배정된 아이를 다음 학기 과정으로 한 번 바꾼다 -----
const REVIEW_1 = ['만점왕 국어 1-2', '만점왕 수학 1-2', '겨울방학생활 1학년'];
const PREVIEW_1 = ['만점왕 국어 2-1', '만점왕 수학 2-1', '겨울방학생활 2학년'];

// 기본값이 복습이던 때에 가입한 1학년
async function oldHome() {
  const all = await home();
  await all.env.DB.prepare('UPDATE kids SET grade = 1 WHERE id = ?').bind(all.kidId).run();
  await applyCurriculum(all.env, all.kidId, defaultPlan(1, MON, 'review'), MON);
  const titles = async () => (await env_tasks(all.P, all.kidId)).map((t) => t.title);
  assert.deepEqual(await titles(), REVIEW_1);
  return { ...all, titles };
}

test('복습으로 배정됐던 1학년은 정시 작업이 2학년 과정으로 바꿔 주고, 이미 한 기록은 남긴다', async () => {
  const { env, K, today, kidId, titles } = await oldHome();
  const t = await today();
  await K('POST', `/api/kid/items/${t.items[0].id}/done`, { date: t.date, note: '재미있었어요' });
  await runSchedule(env, MON);
  assert.deepEqual(await titles(), PREVIEW_1);
  const now = await today();
  assert.deepEqual(now.items.filter((i) => i.done).map((i) => i.title), ['만점왕 국어 1-2 1강']); // 오늘 찍은 도장은 그대로
  assert.deepEqual(now.items.filter((i) => !i.done).map((i) => i.title), PREVIEW_1.map((x) => `${x} 1강`));
  assert.deepEqual((await today(TUE)).items.map((i) => i.title), PREVIEW_1.map((x) => `${x} 1강`));
  const old = await env.DB.prepare('SELECT COUNT(*) AS n FROM tasks WHERE kid_id = ? AND active = 0').bind(kidId).first('n');
  assert.equal(old, 3); // 예전 강의는 지우지 않고 멈춘다
});

test('부모가 강좌나 요일을 고친 계획은 바꾸지 않는다', async () => {
  for (const change of [(slots) => slots.filter((s) => !(s.weekday === 7 && s.courseId === '100006226')), (slots) => [...slots, { weekday: 3, courseId: '100007264' }]]) {
    const { env, P, kidId, titles } = await oldHome();
    const slots = change(defaultPlan(1, MON, 'review').slots.map(({ weekday, courseId }) => ({ weekday, courseId })));
    assert.equal((await P('POST', '/api/parent/curriculum/apply', { kid: kidId, slots })).status, 200);
    const before = await titles();
    await runSchedule(env, MON);
    assert.deepEqual(await titles(), before);
  }
});

test('한 번 바꾼 뒤에는, 부모가 복습을 골라 적용해도 다시 바꾸지 않는다', async () => {
  const { env, P, kidId, titles } = await oldHome();
  await runSchedule(env, MON);
  const { proposal } = await (await P('GET', `/api/parent/curriculum?kid=${kidId}&direction=review`)).json();
  await P('POST', '/api/parent/curriculum/apply', { kid: kidId, slots: proposal.slots.map(({ weekday, courseId }) => ({ weekday, courseId })) });
  assert.deepEqual(await titles(), REVIEW_1);
  for (const now of [MON, TUE]) await runSchedule(env, now);
  assert.deepEqual(await titles(), REVIEW_1);
});

test('아이가 많으면 여러 번에 나누어 바꾸고, 6학년처럼 바꿀 것이 없는 아이가 있어도 끝난다', async () => {
  const env = makeEnv();
  await setupParent(env);
  const ids = [];
  for (let i = 0; i < 6; i += 1) { await signupKid(env, { loginId: `kid${i}`, name: '다솜' }); ids.push(await kidIdOf(env, `kid${i}`)); }
  for (const [i, id] of ids.entries()) {
    const grade = i === 0 ? 6 : 1;
    await env.DB.prepare('UPDATE kids SET grade = ? WHERE id = ?').bind(grade, id).run();
    await applyCurriculum(env, id, defaultPlan(grade, MON, 'review'), MON);
  }
  const left = async () => env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE active = 1 AND title IN ('만점왕 국어 1-2', '만점왕 수학 1-2', '겨울방학생활 1학년')").first('n');
  const marker = async () => env.DB.prepare("SELECT value FROM settings WHERE key = 'next_term_default'").first('value');
  assert.equal(await left(), 15);
  await runSchedule(env, MON);
  assert.ok((await left()) > 0 && (await left()) < 15, `한 번에 다 바꾸지 않는다: ${await left()}`);
  assert.equal(await marker(), null);
  for (let i = 0; i < 3; i += 1) await runSchedule(env, MON);
  assert.equal(await left(), 0);
  assert.ok(await marker());
  assert.equal(await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE kid_id = ? AND active = 1 AND title LIKE '%6-2'").bind(ids[0]).first('n'), 4); // 6학년은 그대로
});
