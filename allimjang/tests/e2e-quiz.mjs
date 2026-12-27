// 강의 뒤 퀴즈를 실제 브라우저로 끝까지 풀어 보는 확인 스크립트: 휴대전화의 2학년, 태블릿의 5학년.
// 준비와 실행은 run-e2e.mjs 가 한다: `ONLY=quiz npm run e2e`. 화면 그림은 tests/shots/ 에 남는다.
import { createRequire } from 'node:module';
import { BASE, SHOTS, PARENT, sql, write, send, kstDate, ensureParent, familyCode, makeLog, pretendEbs, overflow } from './helpers/e2e.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const { check, watch, finish } = makeLog({ expected: [400, 401, 403, 409], gone: /\/api\/kid\/items\/\d+\/quiz$/ });

// 화면이 가장 붐비는 문제들: 긴 글과 긴 보기, 분수, 그림. 순서대로 [맞힘, 틀림, 맞힘]으로 푼다.
const HARD = {
  young: [
    { q: '이 도형의 이름은 무엇일까요?', f: 'shape:3', c: ['사각형', '삼각형', '원'], a: 1, w: '곧은 선 3개로 둘러싸인 도형은 삼각형이에요.' },
    { q: '520 - 530 - 540 - (   )|10씩 뛰어 세었어요. 빈칸에 알맞은 수는?', c: ['541', '640', '550', '560'], a: 2, w: '10씩 뛰어 세면 십의 자리 숫자가 1씩 커져요.' },
    { q: '막대의 길이는 몇 cm일까요?', f: 'ruler:2:7', c: ['7 cm', '5 cm', '9 cm', '2 cm'], a: 1, w: '2부터 7까지 1 cm가 5번 들어가요.' },
  ],
  old: [
    { q: '좋아하는 운동을 조사한 띠그래프입니다. □ 안에 알맞은 수는?', f: 'band:축구=45,수영=?25,줄넘기=20,배드민턴=10', c: ['20', '30', '25', '75'], a: 2, w: '백분율의 합은 100%입니다. 100 - 45 - 20 - 10 = 25' },
    { q: '㉠아침밥은 힘을 낼 영양분을 준다. ㉡아침밥을 먹으면 집중이 잘된다. ㉢우리 집 시계는 파란색이다. ㉣그러므로 아침밥을 먹자.|빼야 할 문장은?', c: ['내가 이 책을 좋아하는 까닭은 재미있기 때문이다.', '내가 이 책을 좋아하는 까닭은 정말 재미있었다.', '내가 이 책을 좋아하는 까닭은 아주 재미있겠다.', '내가 이 책을 좋아하는 까닭은 재미있어서 좋아한다.'], a: 0, w: '시계 이야기는 아침밥과 관련이 없습니다.' },
    { q: '물 {8/3} L를 4명이 똑같이 나누어 마시려고 합니다. 한 명이 마실 물은 몇 L일까요?', c: ['{2/3} L', '1{1/3} L', '{8/7} L', '{3/2} L'], a: 0, w: '{8/3} ÷ 4 = {8/12} = {2/3}이므로 한 명이 {2/3} L씩 마십니다.' },
  ],
};

async function run(browser, { width, height, loginId, name, grade, course, title, subject, hard }) {
  const tag = `quiz-${width}`;
  const phone = width < 860;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await pretendEbs(context);
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  watch(page, tag, { quiet: /\/quiz$/ });
  const shot = async (label) => {
    await page.waitForTimeout(1100); // 구멍이 뚫리는 움직임이 끝난 뒤
    check(await overflow(page) <= 0, `${label}: 옆으로 넘치지 않는다`);
    await page.screenshot({ path: `${SHOTS}/${tag}-${label}.png`, fullPage: true });
    if (phone) return;
    await page.setViewportSize({ width: height, height: width }); // 태블릿은 세로로 들고도 본다
    check(await overflow(page) <= 0, `${label}(세로): 옆으로 넘치지 않는다`);
    await page.screenshot({ path: `${SHOTS}/${tag}-${label}-upright.png`, fullPage: true });
    await page.setViewportSize({ width, height });
  };
  console.log(`\n[${tag}] ${grade}학년 ${title}`);

  await page.goto(BASE + '/');
  await send(page, 'POST', '/api/kid/signup', { name, loginId, password: 'pw12', familyCode: familyCode() });
  await send(page, 'POST', '/api/kid/grade', { grade });
  const { id: kid, family_id: family } = sql(`SELECT id, family_id FROM kids WHERE login_id = '${loginId}'`)[0];
  // 요일과 달에 상관없이 같은 강의가 나오도록 자동 배정분 대신 정해 둔 강좌 두 번(문제은행 그대로, 붐비는 문제)을 넣는다.
  const day = kstDate();
  const lesson = (start, sort) => `INSERT INTO tasks (family_id, kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
    VALUES (${family}, ${kid}, 'ebs', '${title}', '${subject}', '1,2,3,4,5,6,7', 'note', '강', ${start}, 1, 54, '${course}', '2026-01-01T00:00:00.000Z', 1, ${sort}, '2026-01-01T00:00:00.000Z')`;
  await write(`UPDATE tasks SET active = 0 WHERE kid_id = ${kid}`, `DELETE FROM day_items WHERE kid_id = ${kid}`, `DELETE FROM days WHERE kid_id = ${kid}`, lesson(7, 100), lesson(20, 101));
  await page.reload();
  const rows = page.locator('.row');
  await rows.nth(1).waitFor();
  check((await rows.first().innerText()).includes('짧은 퀴즈를 풀어요'), '알림장에 퀴즈가 있다고 적혀 있다');
  const second = sql(`SELECT id FROM tasks WHERE kid_id = ${kid} AND sort = 101`)[0].id;
  await write(`INSERT INTO quizzes (family_id, kid_id, date, task_id, course, no_from, sheet, made_at) VALUES (${family}, ${kid}, '${day}', ${second}, '${course}', 20, '${JSON.stringify(hard)}', '2026-01-01T00:00:00.000Z')`);

  const ticket = page.locator('#ticket'); const quiz = page.locator('#quiz');
  const picks = quiz.locator('.q-pick'); const next = quiz.locator('#q-next');
  const sheetOf = (no) => JSON.parse(sql(`SELECT sheet FROM quizzes WHERE kid_id = ${kid} AND no_from = ${no}`)[0].sheet);
  const watchLecture = async () => {
    const [lecture] = await Promise.all([context.waitForEvent('page'), ticket.getByRole('link', { name: '강의 보러 가기' }).click()]);
    await lecture.close();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  };
  // 두 번 두드려 잘못 눌리는 것을 막느라, 새 화면이 나온 바로 뒤의 누름은 받지 않는다. 사람처럼 잠깐 보고 누른다.
  const look = () => page.waitForTimeout(600);
  const turn = async () => { await look(); await next.click(); };
  const answer = async (q, correct) => {
    await look();
    await picks.nth(correct ? q.a : (q.a + 1) % q.c.length).click();
    await next.waitFor();
  };

  // ───── 첫 강의: 문제은행이 낸 문제를 풀다가 나갔다 온다 ─────
  await rows.first().locator('.task').click();
  await ticket.waitFor();
  check(await ticket.getByRole('button', { name: /퀴즈/ }).count() === 0 && /퀴즈 3문제/.test(await ticket.innerText()), '강의를 보러 가기 전에는 퀴즈를 열 수 없고, 있다는 말만 보인다');
  await watchLecture();
  check(await ticket.getByRole('button', { name: '도장 찍기' }).count() === 0, '퀴즈를 풀기 전에는 도장 찍는 단추가 없다');
  await shot('1-after-lecture');
  await ticket.getByRole('button', { name: '퀴즈 풀기' }).click();
  await quiz.waitFor();
  const own = sheetOf(7);
  const seen = await quiz.innerText();
  check(own.length === 3 && own[0].c.every((c) => seen.includes(c.replace(/\{.*\}/, ''))), '저장된 첫 문제와 보기가 그대로 나온다');
  check(!/정답/.test(await quiz.evaluate((el) => el.outerHTML)), '풀기 전 화면에는 정답이 어디에도 없다');
  check(await page.evaluate(() => document.activeElement.id) === 'q-ask', '문제부터 읽히도록 초점이 문제에 있다');
  for (const box of await picks.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))) check(box >= 56, `답 단추 높이 ${Math.round(box)}px`);
  // 어디를 두드렸는지와 상관없이, 새 문제가 나온 바로 그 순간의 누름은 답이 되지 않는다.
  const solvedNow = () => JSON.parse(sql(`SELECT picks FROM quizzes WHERE kid_id = ${kid} AND no_from = 7`)[0].picks).length;
  await shot('2-question');
  const before = (await picks.first().boundingBox()).y;
  await answer(own[0], true);
  check((await quiz.locator('.q-pick.ok').innerText()).includes('정답') && await quiz.locator('.q-pick.no').count() === 0, '맞히면 고른 답에 정답이라고 나온다');
  check(await quiz.locator('.q-holes .on').count() === 1, '맞히면 표에 구멍이 하나 뚫린다');
  if (!phone) check(Math.abs((await picks.first().boundingBox()).y - before) < 2, '태블릿에서는 답을 눌러도 답 단추 자리가 움직이지 않는다');
  check(await next.evaluate((el) => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; }), '다음 문제 단추가 화면 안에 보인다');
  await page.getByRole('button', { name: '알림장으로' }).click();
  await rows.first().getByText('퀴즈를 마저 풀고').waitFor();
  await page.reload();
  await rows.first().locator('.task').click();
  await ticket.getByRole('button', { name: '퀴즈 이어서 풀기' }).click();
  await quiz.waitFor();
  check(await quiz.locator('.q-holes .on').count() === 1 && /2번째/.test(await quiz.locator('.q-head').innerText()), '나갔다가 와도 둘째 문제부터 이어서 푼다');
  await answer(own[1], true); await look();
  await next.evaluate((el) => { el.click(); document.querySelector('.q-pick').click(); }); // 두 번 두드림
  check(/3번째/.test(await quiz.locator('.q-head').innerText()), '다음 문제로 넘어간다');
  await look();
  check(solvedNow() === 2 && await picks.first().isEnabled(), '다음 문제를 두 번 두드려도 새 문제의 답이 찍히지 않는다');
  await answer(own[2], true);
  check(await next.innerText() === '결과 보기', '마지막 문제 뒤에는 결과를 본다');
  await turn();
  await quiz.getByText('모두 맞혔어요').waitFor();
  await shot('3-all-right');
  await quiz.getByRole('button', { name: '도장 찍기' }).click();
  await rows.first().locator('.task[aria-pressed="true"]').waitFor();
  check((await rows.first().innerText()).includes('퀴즈도 풀었어요'), '소감 없이도 도장이 찍힌다');

  // ───── 둘째 강의: 붐비는 문제를 풀고, 하나는 틀린다 ─────
  await rows.nth(1).locator('.task').click();
  await watchLecture();
  await ticket.getByRole('button', { name: '퀴즈 풀기' }).click();
  await quiz.waitFor();
  await shot('4-figure');
  await answer(hard[0], true);
  check(await next.getAttribute('aria-describedby') === 'q-why' && (await page.locator('#q-why').textContent()).includes('맞았어요'), '화면 읽기 프로그램이 맞았는지와 풀이를 읽는다');
  await shot('5-figure-right');
  await turn();
  await shot('6-long');
  check(await quiz.locator('#q-ask').getAttribute('aria-describedby') === 'q-read' && await page.locator('#q-read').count() === 1, '읽을 글도 물음과 함께 읽힌다');
  // 서버에 닿지 않으면 그 자리에서 알리고, 다시 누를 수 있다.
  await page.route('**/quiz', (r) => r.abort('internetdisconnected')); await look();
  await picks.first().click();
  await quiz.locator('.err').waitFor();
  check(await picks.first().isEnabled(), '연결이 끊기면 안내가 나오고 다시 누를 수 있다');
  await page.unroute('**/quiz');
  await answer(hard[1], false);
  check((await quiz.locator('.q-pick.no').innerText()).includes('내가 고른 답') && (await quiz.locator('.q-pick.ok').innerText()).includes('정답'), '틀리면 고른 답과 정답을 함께 보여 준다');
  check(await quiz.locator('.q-why:visible').count() === 1 && (await quiz.locator('.q-why:visible').innerText()).includes(hard[1].w), '풀이가 한 번만 보인다');
  check(await quiz.locator('.q-holes .no').count() === 1, '틀린 문제에는 구멍 대신 빗금이 생긴다');
  await shot('7-long-wrong');
  await turn();
  await answer(hard[2], true);
  await shot('8-last-right');
  await turn();
  await quiz.getByText('2문제를 맞혔어요').waitFor();
  if (grade <= 2) {
    await quiz.getByRole('button', { name: '재미있었어요' }).click();
    check(await quiz.getByRole('button', { name: '재미있었어요' }).getAttribute('aria-pressed') === 'true', '소감을 고르면 고른 것이 표시된다(도장은 아직)');
  } else await quiz.getByLabel('한 줄 소감').fill('띠그래프가 재미있었다');
  await shot('9-result');
  await quiz.getByRole('button', { name: '도장 찍기' }).click();
  await rows.nth(1).locator('.task[aria-pressed="true"]').waitFor();
  check((await rows.nth(1).innerText()).includes('재미있었'), '소감을 적었으면 도장과 함께 남는다');

  // 도장을 지웠다 다시 찍을 때는 푼 퀴즈를 다시 풀지 않는다.
  await rows.nth(1).locator('.task').click();
  await rows.nth(1).getByRole('button', { name: '도장 지우기' }).click();
  await rows.nth(1).locator('.task[aria-pressed="false"]').waitFor();
  await rows.nth(1).locator('.task').click();
  await ticket.getByRole('button', { name: '도장 찍으러 가기' }).click(); await look();
  await quiz.getByRole('button', { name: '도장 찍기' }).click();
  await rows.nth(1).locator('.task[aria-pressed="true"]').waitFor();
  check(true, '이미 푼 퀴즈는 결과로 바로 간다');

  // 퀴즈를 펴 둔 동안 부모가 과제를 바꾸면, 알림장을 새로 펴고 그 강의의 퀴즈로 바로 돌아갈 수 있다. 부모가 대신 찍으면 풀었다고 적지 않는다.
  await write(lesson(33, 102), `DELETE FROM day_items WHERE kid_id = ${kid} AND done_at IS NULL`, `DELETE FROM days WHERE kid_id = ${kid}`);
  await page.reload();
  await rows.nth(2).locator('.task').click();
  await watchLecture();
  await ticket.getByRole('button', { name: '퀴즈 풀기' }).click();
  await quiz.waitFor(); await look();
  await write(`UPDATE day_items SET id = id + 1000 WHERE kid_id = ${kid} AND done_at IS NULL`); // 다시 계산하면 항목 번호가 바뀐다
  await picks.first().click();
  await page.getByText('오늘 과제가 바뀌어서').waitFor();
  await rows.nth(2).locator('.task').click();
  await ticket.getByRole('button', { name: '퀴즈 풀기' }).waitFor();
  check(true, '강의를 다시 보러 가지 않고도 하던 퀴즈로 돌아간다');
  await write(`UPDATE day_items SET done_at = '2026-01-01T00:00:00.000Z', done_by = 'parent' WHERE kid_id = ${kid} AND done_at IS NULL`);
  await page.reload();
  await rows.nth(2).locator('.task[aria-pressed="true"]').waitFor();
  check(!(await rows.nth(2).innerText()).includes('퀴즈도 풀었어요'), '안 푼 퀴즈를 풀었다고 적지 않는다');
  const drawn = hard.find((q) => q.f); // 부모 화면에서 볼, 그림이 있는 문제를 틀린 퀴즈
  await write(`UPDATE quizzes SET sheet = '${JSON.stringify([drawn, drawn, drawn])}', picks = '[${(drawn.a + 1) % drawn.c.length},${drawn.a},${drawn.a}]', done_at = '2026-01-01T00:00:00.000Z' WHERE kid_id = ${kid} AND no_from = 33`);
  await context.close();

  // ───── 부모 화면 ─────
  const parent = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const view = await parent.newPage();
  watch(view, `${tag}-parent`);
  await view.goto(BASE + '/parent/');
  await send(view, 'POST', '/api/parent/login', PARENT);
  await view.reload();
  const card = view.locator('.card', { hasText: name });
  await card.waitFor();
  check((await card.innerText()).includes('퀴즈 3문제 중 3문제를 맞혔습니다') && (await card.innerText()).includes('퀴즈 3문제 중 2문제를 맞혔습니다'), '부모 화면에 강의마다 맞힌 수가 나온다');
  for (const n of [0, 1]) await card.getByText('틀린 문제 보기').nth(n).click();
  const wrong = await card.locator('.item-wrong').first().innerText();
  check(await card.locator('.item-wrong').first().locator('svg').count() === 0 && await card.locator('.item-wrong').nth(1).locator('svg').isVisible(), '그림이 있는 문제는 그림까지 보여 준다');
  check(wrong.includes(hard[1].c[hard[1].a]) && wrong.includes(hard[1].c[hard[1].a + 1]), '틀린 문제의 고른 답과 정답을 볼 수 있다');
  check(!/[{}|]/.test(await card.innerText()), '분수와 글 나눔 표시가 그대로 드러나지 않는다');
  check(await overflow(view) <= 0, '부모 화면이 옆으로 넘치지 않는다');
  await view.screenshot({ path: `${SHOTS}/${tag}-parent.png`, fullPage: true });
  await parent.close();
}

const browser = await chromium.launch();
try {
  const first = await browser.newPage();
  await first.goto(BASE + '/parent/');
  await ensureParent(first);
  await first.close();
  await Promise.all([
    run(browser, { width: 390, height: 844, loginId: 'e2e_quiz_phone', name: '나래', grade: 2, course: '100006191', title: '만점왕 수학 2-1', subject: '수학', hard: HARD.young }),
    run(browser, { width: 1280, height: 800, loginId: 'e2e_quiz_tab', name: '가람', grade: 5, course: '100007147', title: '만점왕 수학 6-1', subject: '수학', hard: HARD.old }),
  ]);
} catch (e) {
  check(false, `중단: ${e.message.split('\n').slice(0, 4).join(' / ')}`);
} finally {
  await browser.close();
}
finish();
