// EBS가 이 기기를 막을 때의 아이 화면을 실제 브라우저로 끝까지 눌러 보는 확인 스크립트(자동 시험 묶음에는 들어가지 않는다).
// 준비와 실행은 run-e2e.mjs 가 한다: `ONLY=door npm run e2e`. 화면 그림은 tests/shots/ 에 남는다.
import { createRequire } from 'node:module';
import { BASE, SHOTS, sql, write, ensureParent, familyCode, makeLog, pretendEbs, overflow } from './helpers/e2e.mjs';

const { chromium } = createRequire(import.meta.url)('playwright'); // 전역에 설치된 Playwright를 쓴다
const { check, watch, finish } = makeLog({ expected: [400, 401, 403] }); // 로그인 전의 401, 가정이 없을 때의 401·400, 흉내 낸 EBS의 403

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const GALAXY = 'Mozilla/5.0 (Linux; Android 14; SM-A175N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

// 하얀 "Forbidden" 화면으로 보내지 않고 안내를 보여 주고, 풀리면 저절로 입장권으로 돌아온다.
async function run(browser, { width, height, userAgent, loginId, grade }) {
  const tag = `${width}-${loginId}`;
  const iphone = userAgent === IPHONE;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, userAgent, hasTouch: true, isMobile: true });
  const now = { ebs: 'open', net: null }; // 지금 EBS가 답하는 모양과, 우리 서버의 접속 확인이 답할 것(null 이면 실제 서버)
  await pretendEbs(context, now);
  await context.route('**/api/net', (r) => {
    if (now.net === null) return r.continue();
    return now.net === 'dead' ? r.abort('internetdisconnected') : r.fulfill({ json: { hidden: now.net === 'hidden' } });
  });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  watch(page, tag, { quiet: /primary\.ebs\.co\.kr|\/api\/net/ });
  const shot = (label) => page.screenshot({ path: `${SHOTS}/${tag}-${label}.png`, fullPage: true });
  const upright = async (label) => { // 태블릿은 세로로 들고도 본다
    if (iphone) return;
    await page.setViewportSize({ width: height, height: width });
    await tidy(`${label}(세로)`);
    await shot(`${label}-upright`);
    await page.setViewportSize({ width, height });
  };
  const tidy = async (what) => check(await overflow(page) <= 0, `${what}: 옆으로 넘치지 않는다`);
  console.log(`\n[${tag}] EBS 문, ${iphone ? '아이폰' : '안드로이드'}, ${grade}학년`);

  await page.goto(BASE + '/');
  await page.getByRole('button', { name: /처음 왔어요/ }).click();
  await page.getByLabel('이름').fill('가람');
  await page.getByLabel('아이디').fill(loginId);
  for (const name of ['password', 'password2']) await page.locator(`input[name="${name}"]`).fill('pw12');
  await page.getByLabel('가족 코드').fill(familyCode());
  await page.getByRole('button', { name: '가입하기' }).click();
  await page.getByRole('button', { name: `${grade}학년`, exact: true }).click();
  await page.getByRole('button', { name: `${grade}학년으로 시작하기` }).click();
  // 이 확인은 문이 열리고 막히는 모습이 대상이라, 어느 달에 돌려도 퀴즈가 없는 강좌로 맞춘다.
  const kid = sql(`SELECT id FROM kids WHERE login_id = '${loginId}'`)[0].id;
  await page.locator('.streak').waitFor();
  await write(`UPDATE tasks SET course_id = '100006226' WHERE kid_id = ${kid}`, `DELETE FROM day_items WHERE kid_id = ${kid}`, `DELETE FROM days WHERE kid_id = ${kid}`);
  await page.reload();
  const lesson = page.locator('.task').first();
  const ticket = page.locator('#ticket');
  const gate = (kind) => page.locator(`#gate[data-kind="${kind}"]`);
  const go = ticket.getByRole('link', { name: '강의 보러 가기' });
  const back = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // 다른 앱에 갔다가 돌아온 것
  // 시계를 앞으로 돌린다. 확인하는 도중에 돌리면 기다리는 한도(4초)가 먼저 끝나 버리므로, 오가던 요청이 끝난 다음에 돌린다.
  let flying = 0;
  const isDoor = (r) => /primary\.ebs\.co\.kr|\/api\/net/.test(r.url());
  page.on('request', (r) => { if (isDoor(r)) flying += 1; });
  for (const end of ['requestfinished', 'requestfailed']) page.on(end, (r) => { if (isDoor(r)) flying -= 1; });
  const leap = async (ms) => {
    do await new Promise((resolve) => { setTimeout(resolve, 80); }); while (flying > 0);
    await page.clock.fastForward(ms);
  };
  const seen = (result) => sql(`SELECT COALESCE(SUM(n), 0) AS n FROM ebs_door WHERE device = '${iphone ? '아이폰' : '안드로이드'}' AND result = '${result}'`)[0].n;

  // 막혀 있으면 강의로 가는 단추 대신 안내가 나온다. 다른 과제를 먼저 하러 갈 수도 있다.
  now.ebs = 'shut';
  await lesson.click();
  await gate('shut').waitFor();
  check(await page.getByRole('link', { name: /강의 보러 가기/ }).count() === 0 && context.pages().length === 1, 'EBS가 막혀 있으면 강의로 보내지 않고 안내를 보여 준다');
  await tidy('문이 닫힌 안내');
  await shot('10-door-shut');
  await upright('10-door-shut');
  await page.getByRole('button', { name: '지금 다시 확인하기' }).click();
  await gate('shut').getByText('아직 닫혀 있어요').waitFor();
  await page.getByRole('button', { name: '알림장으로' }).click();
  await lesson.waitFor();
  await lesson.click();
  await gate('shut').waitFor();
  // 문이 열리면 저절로 입장권이 된다(기다리는 시간은 시계를 앞으로 돌려 흉내 낸다).
  await page.clock.install();
  await back();
  now.ebs = 'open';
  await leap(30000);
  await go.waitFor();
  check(await page.getByText('EBS 문이 열렸어요').count() === 1, '문이 열리면 저절로 입장권으로 돌아오고 알려 준다');
  await shot('11-door-opened');
  check(seen('shut') >= 1 && seen('open') >= 1, '열림과 막힘의 횟수가 남는다');

  // 인터넷이 끊겼을 때는 끊겼다고 알려 주고, 이어지면 저절로 돌아온다.
  await page.getByRole('button', { name: '알림장으로' }).click();
  Object.assign(now, { ebs: 'dead', net: 'dead' });
  await leap(120000);
  await lesson.click();
  await gate('offline').waitFor();
  await tidy('인터넷이 끊긴 안내');
  await shot('12-door-offline');
  Object.assign(now, { ebs: 'open', net: null });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await go.waitFor();
  check(true, '인터넷이 이어지면 저절로 입장권으로 돌아온다');

  if (iphone) {
    // 비공개 릴레이가 켜져 있으면 지금 열리더라도 설정 안내를 먼저 보여 준다.
    await page.getByRole('button', { name: '알림장으로' }).click();
    now.net = 'hidden';
    await leap(120000);
    await lesson.click();
    await gate('relay').waitFor();
    const text = (await gate('relay').innerText()).replaceAll('\u00a0', ' ');
    check(['아이폰 설정을 바꿔 주세요', '내 이름', 'iCloud', '맨 아래쪽까지 내리세요', 'iCloud+ 기능', '비공개 릴레이 끄기'].every((t) => text.includes(t)), '비공개 릴레이가 켜져 있으면 끄는 차례를 보여 준다');
    await tidy('비공개 릴레이 안내');
    await shot('13-door-relay');
    await page.getByRole('button', { name: '껐어요. 다시 확인하기' }).click();
    await gate('relay').getByText('아직 켜져 있어요').waitFor();
    await shot('14-door-relay-still');
    now.net = null; // 설정 앱에서 끄고 돌아왔다
    await back();
    await go.waitFor();
    check(true, '끄고 돌아오면 저절로 입장권이 나온다');
  }

  // 미리 확인했는데도 하얀 화면이 나왔을 때: 단추를 누르면 기기에 맞는 안내가 나온다.
  await page.getByRole('button', { name: '하얀 화면에 영어만 나와요' }).click();
  await gate(iphone ? 'relay' : 'help').waitFor();
  await tidy('하얀 화면 안내');
  await shot('15-door-help');
  await upright('15-door-help');
  await page.getByRole('button', { name: /다시 확인하기/ }).click();
  await go.waitFor();
  check(seen('reported') >= 1, '하얀 화면이 나왔다고 알린 횟수가 남는다');

  // 막혀 있어도 그냥 열어 볼 수 있고(막다른 길이 되지 않게), 보고 온 강의는 막혀도 도장을 찍을 수 있다.
  now.ebs = 'shut';
  await page.getByRole('button', { name: '알림장으로' }).click();
  await leap(120000);
  await lesson.click();
  await gate('shut').waitFor();
  const [forced] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', { name: '그래도 열어 보기' }).click()]);
  await forced.close();
  const stampers = ticket.getByRole('button', { name: grade <= 2 ? '재미있었어요' : '도장 찍기' });
  await stampers.waitFor();
  check(seen('forced') >= 1, '안내를 보고도 열어 본 횟수가 남는다');
  await back();
  if (grade > 2) await ticket.getByLabel('한 줄 소감').fill('쓰던 소감');
  await leap(120000);
  await ticket.getByRole('button', { name: '강의 다시 보기' }).click();
  await gate('shut').waitFor();
  check(true, '막힌 것을 알고 있으면 다시 보기를 눌러도 안내가 나온다');
  now.ebs = 'open';
  await page.getByRole('button', { name: '지금 다시 확인하기' }).click();
  await ticket.getByRole('link', { name: '강의 다시 보기' }).waitFor();
  if (grade > 2) check(await ticket.getByLabel('한 줄 소감').inputValue() === '쓰던 소감', '안내를 보고 돌아와도 쓰던 소감이 남아 있다');
  await context.close();
}

const run_id = Date.now().toString(36).slice(-6); // 다시 돌려도 아이디가 겹치지 않게
const browser = await chromium.launch();
try {
  const setup = await browser.newPage();
  await setup.goto(BASE + '/parent/');
  await ensureParent(setup);
  await setup.context().close();
  await Promise.all([
    run(browser, { width: 390, height: 780, userAgent: IPHONE, loginId: `e2e_i_${run_id}`, grade: 5 }),
    run(browser, { width: 1280, height: 800, userAgent: GALAXY, loginId: `e2e_a_${run_id}`, grade: 1 }),
  ]);
} catch (e) {
  let i = 0;
  for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `${SHOTS}/door-failed-${++i}.png`, fullPage: true }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
finish();
