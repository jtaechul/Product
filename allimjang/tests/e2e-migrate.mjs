// 한 가정만 쓰던 옛 자료가 실제 실행기(workerd와 D1)에서 새 구조로 옮겨지는지, 그 뒤 부모와 아이가 그대로 쓰는지 확인한다.
// run-e2e.mjs 가 옛 자료를 넣은 뒤 부른다(KID_TOKEN 은 옛 구조에서 로그인해 있던 아이의 로그인 값).
import { createRequire } from 'node:module';
import { BASE, PARENT, sql, send, makeLog, shoot, overflow } from './helpers/e2e.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
// 410: 옛 자료에는 사진 파일이 없다. 그 과제의 날짜(12월 27일)에 돌리면 오늘 화면이 사진을 불러 "보관 기간이 지났다"는 답을 받는다.
const { problems, check, watch, finish } = makeLog({ expected: [400, 401, 409, 410] });
const browser = await chromium.launch();
try {
  const count = (table) => sql(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
  const kidCtx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
  await kidCtx.addCookies([{ name: '__Host-kid', value: process.env.KID_TOKEN, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
  const kid = await kidCtx.newPage(); watch(kid, 'kid');
  await kid.goto(BASE + '/');
  await kid.locator('.streak').waitFor();
  check((await kid.locator('h1').innerText()).includes('가람'), '옮긴 뒤에도 아이는 다시 로그인하지 않고 알림장이 열린다');
  check(count('families') === 1 && count('kids') === 2 && count('tasks') === 3 && count('skips') === 1, '가정 1곳, 아이 2명, 과제 3개, 쉬는 날 1개가 그대로다');
  check(sql("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'backup_v1_%'")[0].n > 0, '옮기기 전 사본이 있다');

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); watch(page, 'parent');
  const asked = [];
  page.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
  await page.goto(BASE + '/parent/');
  await page.locator('#needs-id').waitFor();
  await shoot(page, 'migrate-1-needs-id');
  check(await overflow(page) <= 0, '로그인 화면이 옆으로 넘치지 않는다');
  await page.getByLabel('아이디').fill(PARENT.loginId);
  await page.getByLabel('비밀번호').fill(PARENT.password + 'x');
  await page.getByRole('button', { name: '들어가기', exact: true }).click();
  await page.locator('#flash:not([hidden])', { hasText: '맞지 않아요' }).waitFor();
  check(sql('SELECT login_id FROM parents')[0].login_id === null, '틀린 비밀번호로는 아이디가 정해지지 않는다');
  await page.getByLabel('비밀번호').fill(PARENT.password);
  await page.getByRole('button', { name: '들어가기', exact: true }).click();
  await page.getByRole('navigation').waitFor();
  check(asked.length === 1 && asked[0].includes(`"${PARENT.loginId}"`), '아이디를 정하기 전에 이 아이디가 맞는지 한 번 묻는다');
  check(sql('SELECT login_id FROM parents')[0].login_id === PARENT.loginId, '처음 넣은 아이디와 옛 비밀번호로 들어오고, 그 아이디로 정해진다');
  const s = (await send(page, 'GET', '/api/parent/settings')).data;
  check(s.familyName === '우리 집' && s.isOwner && s.kids.length === 2 && s.vacationStart === '2026-12-20', '가정 이름은 "우리 집", 방학과 아이가 그대로다');
  const history = (await send(page, 'GET', '/api/parent/history?kid=3&month=2026-12')).data;
  check(JSON.stringify(history).includes('2026-12-27'), '지난 기록이 부모 화면에 보인다');

  // 뒤의 확인이 같은 가정을 이어서 쓴다: 아이를 지우고 방학 기간을 비운다.
  for (const k of s.kids) check((await send(page, 'DELETE', `/api/parent/kids/${k.id}`)).status === 200, '옮겨 온 아이 계정을 지웠다');
  check(sql("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'backup_v1_%'")[0].n === 0, '아이를 지우면 옮기기 전 사본도 지워진다');
  check((await send(page, 'PUT', '/api/parent/settings', { vacationStart: '', vacationEnd: '', signupOpen: true })).status === 200, '다음 확인을 준비했다');
} catch (e) {
  problems.push('중단: ' + e.message.split('\n')[0]);
} finally {
  await browser.close();
}
finish();
