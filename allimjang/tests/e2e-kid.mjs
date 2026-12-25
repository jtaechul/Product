// 아이 화면을 실제 브라우저로 끝까지 눌러 보는 확인 스크립트(자동 시험 묶음에는 들어가지 않는다).
// 준비: allimjang 폴더에서 `npx wrangler@4.20.0 dev --port 8787` 을 띄워 둔다(로컬 데이터베이스 사용).
// 실행: `node tests/e2e-kid.mjs`  → 화면 그림은 tests/shots/ 에 남는다.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright'); // 전역에 설치된 Playwright를 쓴다
const BASE = process.env.BASE || 'http://localhost:8787';
const SHOTS = process.env.SHOTS || new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

function sql(command) {
  const out = execFileSync('npx', ['wrangler@4.20.0', 'd1', 'execute', 'allimjang', '--local', '--json', '--command', command],
    { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return JSON.parse(out.slice(out.indexOf('[')))[0].results;
}

const problems = [];
function watch(page, who) {
  // 로그인 전의 401과 일부러 낸 400은 정상 응답이라 문제로 세지 않는다. 그 밖의 오류(CSP 위반 포함)는 모두 센다.
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource: the server responded with a status of 40[01]/.test(m.text())) return;
    problems.push(`${who} console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`${who} pageerror: ${e.message}`));
}
const check = (cond, what) => { if (!cond) { problems.push('확인 실패: ' + what); console.log('  ✗ ' + what); } else console.log('  ✓ ' + what); };

async function run(browser, { width, height, loginId, name, grade, tasks }) {
  const tag = `${width}-${loginId}`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  // 확인 중에는 실제 EBS에 접속하지 않는다.
  await context.route('https://primary.ebs.co.kr/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>EBS</p>' }));
  const page = await context.newPage();
  watch(page, tag);
  const shot = (label) => page.screenshot({ path: `${SHOTS}/${tag}-${label}.png`, fullPage: true });
  console.log(`\n[${tag}] ${name}, ${grade}학년, 과제 ${tasks.length}개`);

  await page.goto(BASE + '/');
  await page.getByRole('button', { name: '알림장 펴기' }).waitFor();
  await shot('1-login');
  await page.getByRole('button', { name: /처음 왔어요/ }).click();
  await page.getByLabel('이름').fill(name);
  await page.getByLabel('아이디').fill(loginId);
  await page.locator('input[name="password"]').fill('pw12');
  await page.locator('input[name="password2"]').fill('pw13');
  const familyCode = sql("SELECT value FROM settings WHERE key = 'family_code'")[0].value;
  await page.getByLabel('가족 코드').fill(familyCode.toLowerCase());
  await page.getByRole('button', { name: '가입하기' }).click();
  await page.getByRole('alert').filter({ hasText: '서로 달라요' }).waitFor();
  check(sql(`SELECT COUNT(*) AS n FROM kids WHERE login_id = '${loginId}'`)[0].n === 0, '비밀번호 두 칸이 다르면 가입되지 않는다');
  await page.locator('input[name="password2"]').fill('pw12');
  await shot('2-signup');
  await page.getByRole('button', { name: '가입하기' }).click();
  await page.getByRole('heading', { name: '몇 학년인가요?' }).waitFor();

  const kidId = sql(`SELECT id FROM kids WHERE login_id = '${loginId}'`)[0].id;
  await page.getByRole('button', { name: `${grade}학년`, exact: true }).click();
  await shot('3-grade');
  await page.getByRole('button', { name: `${grade}학년으로 시작하기` }).click();
  await page.locator('.streak').waitFor();

  // 학년을 고르면 EBS 강의가 자동으로 배정된다.
  const auto = sql(`SELECT COUNT(*) AS n FROM tasks WHERE kid_id = ${kidId} AND kind = 'ebs' AND active = 1`)[0].n;
  check(auto === (grade <= 2 ? 3 : 5), `학년을 고르면 EBS 강의 ${auto}개가 자동으로 배정된다`);
  // 그 뒤의 확인은 요일과 상관없이 같은 과제로 해야 하므로, 자동 배정분을 끄고 정해 둔 과제를 넣은 뒤 오늘을 다시 연다.
  sql(`UPDATE tasks SET active = 0 WHERE kid_id = ${kidId}`);
  sql(`DELETE FROM day_items WHERE kid_id = ${kidId}`);
  sql(`DELETE FROM days WHERE kid_id = ${kidId}`);
  tasks.forEach((t, i) => sql(
    `INSERT INTO tasks (kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
     VALUES (${kidId}, '${t.kind || 'plain'}', '${t.title}', '${t.subject}', '1,2,3,4,5,6,7', '${t.proof}', ${t.unit ? `'${t.unit}'` : 'NULL'},
       ${t.base_start ?? 'NULL'}, ${t.per_day ?? 'NULL'}, ${t.last_no ?? 'NULL'}, ${t.course_id ? `'${t.course_id}'` : 'NULL'}, '2026-01-01T00:00:00.000Z', 1, ${100 + i}, '2026-01-01T00:00:00.000Z')`));
  await page.reload();
  await page.locator('.streak').waitFor();

  if (tasks.length === 0) {
    await shot('4-rest-day');
    check(await page.getByText('오늘은 쉬는 날이에요').isVisible(), '쉬는 날 화면이 보인다');
    check(await page.locator('#report').count() === 0, '쉬는 날에는 알리기 단추가 없다');
    await context.close();
    return;
  }
  await shot('4-notebook-start');
  check(await page.locator('.task').count() === tasks.length, `과제 ${tasks.length}개가 보인다`);
  check((await page.locator('.count').innerText()).includes(`도장 0 / ${tasks.length}`), '도장 수가 0에서 시작한다');
  check(await page.locator('.character svg').getAttribute('aria-label') === '새싹이: 씨앗이 잠든 화분', '캐릭터가 잠든 화분으로 시작한다');

  // 과제마다 인증 방식대로 도장을 찍는다.
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    const row = page.locator('.row').nth(i);
    await row.locator('.task').click();
    // EBS 과제를 누르면 알림장 대신 수업 입장권 화면이 열린다. 도장 찍는 칸은 입장권의 오른쪽 조각에 있다.
    const ticket = page.locator('#ticket');
    const scope = t.kind === 'ebs' ? ticket : row;
    if (t.kind === 'ebs') {
      await ticket.waitFor();
      check(await page.locator('.task').count() === 0, 'EBS 과제를 누르면 입장권 화면으로 바뀐다');
      check((await ticket.innerText()).includes(t.title), `입장권에 강좌 이름 "${t.title}" 이 적혀 있다`);
      check(/\d+강/.test(await ticket.locator('.t-num').innerText()), '입장권에 몇 강인지 크게 적혀 있다');
      const link = ticket.getByRole('link', { name: '강의 보러 가기' });
      check((await link.getAttribute('href')).startsWith('https://primary.ebs.co.kr/course/view?courseId='), 'EBS 열기 주소가 EBS 초등이다');
      check(await link.getAttribute('target') === '_blank' && (await link.getAttribute('rel')).includes('noopener'), 'EBS는 새 창으로 열린다');
      // 강의를 보러 가기 전에는 소감을 고르거나 도장을 찍을 수 없다.
      const stampers = ticket.getByRole('button', { name: grade <= 2 ? '재미있었어요' : '도장 찍기' });
      check(await stampers.count() === 0 && await ticket.getByText('도장 찍는 곳').count() === 1, '강의를 보러 가기 전에는 도장 찍는 곳만 보인다');
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '입장권 화면이 옆으로 넘치지 않는다');
      await shot(`5-task${i + 1}-ebs-ticket`);
      // 알림장으로 돌아갔다가 다시 들어올 수 있다.
      await page.getByRole('button', { name: '알림장으로' }).click();
      await row.locator('.task').waitFor();
      await row.locator('.task').click();
      await ticket.waitFor();
      const [lecture] = await Promise.all([context.waitForEvent('page'), link.click()]);
      await lecture.close();
      await stampers.first().waitFor();
      check(await ticket.getByRole('link', { name: '강의 다시 보기' }).count() === 1, '강의를 보러 간 뒤에는 도장 찍는 단추와 다시 보기가 나온다');
      // 화면으로 돌아오면(다시 보이게 되면) 보고 온 시간이 나온다.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await ticket.locator('.t-time').waitFor();
      check((await ticket.locator('.t-time').innerText()).includes('보고 온 시간'), '돌아오면 보고 온 시간이 보인다');
      await shot(`5-task${i + 1}-ebs-back`);
    }
    if (t.proof === 'photo') {
      await shot(`5-task${i + 1}-photo-panel`);
      await row.locator('input[type=file]').first().setInputFiles(`${SHOTS}/${tag}-1-login.png`);
    } else if (t.proof === 'note' || t.kind === 'ebs') {
      await shot(`5-task${i + 1}-note-panel`);
      if (grade <= 2) await scope.getByRole('button', { name: '재미있었어요' }).click();
      else {
        await scope.getByRole('button', { name: '도장 찍기' }).click(); // 빈 소감은 거절된다
        await scope.locator('.err').waitFor();
        check((await scope.locator('.err').innerText()).includes('소감'), '빈 소감은 안내와 함께 거절된다');
        await scope.getByLabel('한 줄 소감').fill('<b>굵게</b> 재미있었다 & 조금 어려웠다');
        await scope.getByRole('button', { name: '도장 찍기' }).click();
      }
    }
    await row.locator('.task[aria-pressed="true"]').waitFor();
    if (t.kind === 'ebs') {
      const saved = await page.evaluate(() => fetch('/api/kid/today').then((r) => r.json()));
      const mine = saved.items.find((it) => it.kind === 'ebs' && it.done && it.title.startsWith(t.title));
      check(!!mine && Number.isInteger(mine.watchSec) && mine.watchSec >= 0, '보고 온 시간이 도장과 함께 저장된다');
    }
    check(true, `${i + 1}번 과제 "${t.title}" 도장`);
  }
  await page.locator('#report').waitFor();
  await shot('6-all-done');
  check(await page.locator('.character svg').getAttribute('aria-label') === '새싹이: 꽃이 핀 화분', '다 끝내면 꽃이 핀다');
  check(await page.locator('b').count() === 0, '소감에 넣은 꺾쇠는 글자 그대로 보인다(HTML로 바뀌지 않음)');
  if (tasks.some((t) => t.proof === 'photo')) {
    const thumb = page.locator('.thumb').first();
    check(await thumb.evaluate((img) => img.complete && img.naturalWidth > 0), '올린 사진의 작은 그림이 보인다');
  }

  // 알리기 전에는 도장을 지울 수 있다.
  const first = page.locator('.row').first();
  await first.locator('.task').click();
  await shot('7-undo-panel');
  await first.getByRole('button', { name: '도장 지우기' }).click();
  await first.locator('.task[aria-pressed="false"]').waitFor();
  check(await page.locator('#report').count() === 0, '하나를 지우면 알리기 단추가 사라진다');
  await first.locator('.task').click();
  if (tasks[0].proof === 'photo') await first.locator('input[type=file]').first().setInputFiles(`${SHOTS}/${tag}-1-login.png`);
  if (tasks[0].kind === 'ebs') {
    // 도장을 지운 EBS 과제는 다시 입장권이 열리고, 이미 보고 온 강의라 바로 도장을 찍을 수 있다.
    const again = page.locator('#ticket').getByRole('button', { name: grade <= 2 ? '재미있었어요' : '도장 찍기' });
    await again.waitFor();
    check(await page.locator('#ticket .t-time').count() === 1, '도장을 지워도 보고 온 시간은 남아 있다');
    if (grade > 2) await page.locator('#ticket').getByLabel('한 줄 소감').fill('다시 봤다');
    await again.click();
  }
  await first.locator('.task[aria-pressed="true"]').waitFor();

  await page.locator('#report').click();
  await page.locator('.sent').waitFor();
  await shot('8-reported');
  check(await page.locator('.task:disabled').count() === tasks.length, '알린 뒤에는 과제를 누를 수 없다');
  check((await page.locator('.character svg').innerHTML()).includes('class="fly"'), '알린 뒤 종이비행기가 보인다');

  // 가로로 넘치는 곳이 없는지
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 0, `가로로 넘치지 않는다(넘침 ${overflow}px)`);

  // 다시 열어도 로그인이 유지된다.
  await page.reload();
  await page.locator('.sent').waitFor();
  check(true, '새로 고쳐도 로그인과 기록이 유지된다');
  await context.close();
}

const run_id = Date.now().toString(36).slice(-6); // 다시 돌려도 아이디가 겹치지 않게
const browser = await chromium.launch();
try {
  await run(browser, { width: 600, height: 960, loginId: `e2e_g_${run_id}`, name: '가람', grade: 5, tasks: [
    { title: '수학 문제집', subject: '수학', proof: 'photo', kind: 'progress', unit: '쪽', base_start: 12, per_day: 4, last_no: 60 },
    { title: '만점왕 국어 5-2', subject: '국어', proof: 'note', kind: 'ebs', unit: '강', base_start: 3, per_day: 1, last_no: 50, course_id: '100007264' },
    { title: '책 읽기 30분', subject: '독서', proof: 'note' },
    { title: '줄넘기 100개', subject: '운동', proof: 'check' },
  ] });
  await run(browser, { width: 360, height: 780, loginId: `e2e_n_${run_id}`, name: '나래', grade: 1, tasks: [
    { title: '받아쓰기 연습', subject: '국어', proof: 'photo' },
    { title: '방학생활 1학년', subject: '방학생활', proof: 'note', kind: 'ebs', unit: '강', base_start: 1, per_day: 1, last_no: 20, course_id: '100007000' },
    { title: '그림책 읽기', subject: '독서', proof: 'check' },
  ] });
  // 태블릿을 가로로 놓았을 때: 입장권이 본체와 도장 조각으로 나란히 놓인다.
  await run(browser, { width: 1280, height: 800, loginId: `e2e_t_${run_id}`, name: '나래', grade: 1, tasks: [
    { title: '만점왕 국어 1-2', subject: '국어', proof: 'note', kind: 'ebs', unit: '강', base_start: 7, per_day: 1, last_no: 48, course_id: '100006226' },
    { title: '그림책 읽기', subject: '독서', proof: 'check' },
  ] });
  await run(browser, { width: 360, height: 780, loginId: `e2e_d_${run_id}`, name: '다솜', grade: 3, tasks: [] });
} finally {
  await browser.close();
}
console.log(problems.length ? `\n문제 ${problems.length}건:\n- ` + problems.join('\n- ') : '\n문제 없음');
process.exit(problems.length ? 1 : 0);
