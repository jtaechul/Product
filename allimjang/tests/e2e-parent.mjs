// 부모 화면을 실제 브라우저로 끝까지 눌러 보는 확인 스크립트(자동 시험 묶음에는 들어가지 않는다).
// 준비와 실행은 run-e2e.mjs 가 한다: `ONLY=parent npm run e2e`. 화면 그림은 tests/shots/ 에 남는다.
import { createRequire } from 'node:module';
import { BASE, SHOTS, PARENT, sql, write, send, kstDate, ensureParent, familyCode, makeLog, shoot, overflow, spilledDates } from './helpers/e2e.mjs';
import { defaultPlan } from '../src/curriculum.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const { problems, check, watch: watchPage, finish } = makeLog({ expected: [400, 401, 403] });
// 오늘 5학년에게 배정되는 국어 강좌: 기본값(다음 학기 예습)과 복습. 어느 달에 돌려도 맞게 계산해서 쓴다.
const [next] = defaultPlan(5, new Date()).courses;
const [past] = defaultPlan(5, new Date(), 'review').courses;
const watch = (page, who) => { watchPage(page, who); page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? d.message().match(/"([^"]+)"/)?.[1] || '' : undefined)); };

async function run(browser, { width, height, kidName }) {
  const tag = `parent-${width}`;
  const loginId = `e2e_p${width}_${Date.now().toString(36).slice(-5)}`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  watch(page, tag);
  const shot = (label) => shoot(page, `${tag}-${label}`);
  const tab = async (name) => { await page.getByRole('navigation').getByRole('button', { name, exact: true }).click(); await page.locator('.loading').waitFor({ state: 'detached' }); };
  const noOverflow = async (where) => {
    const over = await overflow(page);
    check(over <= 0, `${where}: 가로로 넘치지 않는다(넘침 ${over}px)`);
    check(await spilledDates(page) === 0, `${where}: 아이폰에서도 날짜 칸이 자기 자리를 넘지 않는다`);
  };
  console.log(`\n[${tag}] ${width}x${height}`);

  // 1. 로그인
  await page.goto(BASE + '/parent/');
  await page.locator('form.card').waitFor();
  await shot('1-login');
  await ensureParent(page);
  await page.context().clearCookies();
  await page.reload();
  check(await page.locator('#needs-id').count() === 0, '아이디가 정해진 뒤에는 아이디를 정하라는 안내가 없다');
  await page.getByLabel('아이디').fill(PARENT.loginId);
  await page.getByLabel('비밀번호').fill(PARENT.password);
  await page.getByRole('button', { name: '들어가기', exact: true }).click();
  await page.getByRole('navigation').waitFor();

  // 이전 확인에서 남은 아이 계정은 부모 API로 지운다(계정 지우기도 함께 확인된다).
  const before = await send(page, 'GET', '/api/parent/settings');
  for (const kid of before.data.kids.filter((k) => k.loginId.startsWith('e2e_'))) await send(page, 'DELETE', `/api/parent/kids/${kid.id}`);
  check((await send(page, 'GET', '/api/parent/settings')).data.kids.length === 0, '남아 있던 확인용 아이 계정을 지웠다');
  await page.reload();
  await page.getByText('아직 가입한 아이가 없습니다').waitFor();
  await shot('2-today-empty');

  // 2. 아이가 가입한다(아이 기기 역할의 다른 브라우저).
  const kidContext = await browser.newContext({ viewport: { width: 600, height: 960 } });
  const kidPage = await kidContext.newPage();
  watch(kidPage, `${tag}-kid`);
  await kidPage.goto(BASE + '/');
  const signup = await send(kidPage, 'POST', '/api/kid/signup', { loginId, password: 'pw12', name: kidName, familyCode: before.data.familyCode });
  check(signup.status === 200, '아이가 가족 코드로 가입한다');
  await send(kidPage, 'POST', '/api/kid/grade', { grade: 5 });
  const { id: kidId, family_id: familyId } = sql(`SELECT id, family_id FROM kids WHERE login_id = '${loginId}'`)[0];

  // 3. 과제 추가: 일반 1개, 진도 1개
  await tab('과제');
  await page.getByRole('button', { name: '과제 추가' }).click();
  await page.getByLabel('과제 이름').fill('일기 쓰기');
  await shot('3-task-form');
  await page.getByRole('button', { name: '저장' }).click();
  await page.locator('.task-title', { hasText: '일기 쓰기' }).waitFor();
  // 안내 문구가 나타나고 사라져도 아래 단추의 자리가 움직이지 않아야 누르려던 것을 놓치지 않는다.
  const addTop = () => page.getByRole('button', { name: '과제 추가' }).evaluate((b) => Math.round(b.getBoundingClientRect().top + window.scrollY));
  await page.locator('#flash:not([hidden])').waitFor();
  const withFlash = await addTop();
  await page.locator('#flash').waitFor({ state: 'hidden' });
  check(await addTop() === withFlash, '안내 문구가 사라져도 화면이 밀리지 않는다');
  await page.getByRole('button', { name: '과제 추가' }).click();
  await page.getByLabel('진도가 나가는 문제집').check();
  await page.getByLabel('과제 이름').fill('수학 문제집');
  await page.getByLabel('과목').selectOption('수학');
  await page.getByLabel('시작 번호').fill('12');
  await page.getByLabel('하루 분량').fill('4');
  await page.getByLabel('마지막 번호').fill('30');
  await shot('4-task-form-progress');
  await page.getByRole('button', { name: '저장' }).click();
  await page.locator('.task-title', { hasText: '수학 문제집' }).waitFor();
  check((await page.locator('.task', { hasText: '수학 문제집' }).locator('.task-meta').innerText()).includes('지금 12쪽'), '진도 과제에 지금 쪽이 보인다');
  // 새 과제는 처음부터 매일이다. 일기 쓰기에서 일요일을 뺐다가 다시 넣어 고치기 양식을 확인한다.
  await page.locator('.task', { hasText: '일기 쓰기' }).getByRole('button', { name: '고치기', exact: true }).click();
  for (let i = 0; i < 2; i += 1) await page.getByRole('button', { name: '일요일', exact: true }).click();
  await page.getByRole('button', { name: '저장' }).click();
  await page.locator('#flash:not([hidden])', { hasText: '과제를 고쳤습니다' }).waitFor();
  for (const name of ['일기 쓰기', '수학 문제집']) check((await page.locator('.task', { hasText: name }).locator('.task-meta').innerText()).startsWith('매일'), `"${name}" 과제가 매일로 보인다`);
  await shot('5-tasks');
  await noOverflow('과제 탭');

  // 4. 아이가 도장을 찍으면 부모의 오늘 탭에 보인다.
  await kidPage.reload();
  await kidPage.locator('.row').first().waitFor();
  check(await kidPage.locator('.row', { hasText: '일기 쓰기' }).count() === 1 && await kidPage.locator('.row', { hasText: '수학 문제집' }).count() === 1, '부모가 넣은 과제 2개가 아이 화면에 보인다');
  const diary = kidPage.locator('.row', { hasText: '일기 쓰기' });
  await diary.locator('.task').click();
  await diary.locator('.task[aria-pressed="true"]').waitFor();
  await tab('오늘');
  await page.locator('.count').waitFor();
  check(/^1\/\d+$/.test((await page.locator('.count').innerText()).replace(/\s/g, '')), '오늘 탭에 끝낸 과제 1개로 보인다');
  check(await page.locator('.item.done').count() === 1, '끝낸 과제에 완료 표시가 있다');
  check(await page.locator('.item-title', { hasText: '수학 문제집 12~15쪽' }).count() === 1, '오늘 문제집 범위는 12~15쪽이다');
  await shot('6-today');
  await noOverflow('오늘 탭');

  // 5. 지난 날 도장 대신 찍기 → 오늘 범위가 다음 쪽으로 바뀐다. 잠긴 날 풀기.
  const yesterday = kstDate(-1);
  const mathTask = sql(`SELECT id FROM tasks WHERE kid_id = ${kidId} AND kind = 'progress'`)[0].id;
  await write(`INSERT INTO days (family_id, kid_id, date, status, reported_at) VALUES (${familyId}, ${kidId}, '${yesterday}', 'reported', '${new Date().toISOString()}')`);
  await write(`INSERT INTO day_items (family_id, kid_id, date, task_id, kind, title, subject, proof, no_from, no_to, sort)
       VALUES (${familyId}, ${kidId}, '${yesterday}', ${mathTask}, 'progress', '수학 문제집 12~15쪽', '수학', 'check', 12, 15, 1)`);
  await tab('기록');
  if (yesterday.slice(0, 7) !== kstDate().slice(0, 7)) await page.getByRole('button', { name: '이전 달' }).click();
  const [, ym, yd] = yesterday.split('-').map(Number);
  await page.getByRole('button', { name: new RegExp(`^${ym}월 ${yd}일 `) }).click();
  await page.getByRole('button', { name: '대신 찍기' }).waitFor();
  await shot('7-history-day');
  await noOverflow('기록 탭');
  await page.getByRole('button', { name: '잠금 풀기' }).click();
  await page.getByRole('button', { name: '잠금 풀기' }).waitFor({ state: 'detached' });
  check(sql(`SELECT status FROM days WHERE kid_id = ${kidId} AND date = '${yesterday}'`)[0].status === 'open', '잠긴 날이 풀렸다');
  await page.getByRole('button', { name: '대신 찍기' }).click();
  await page.locator('.item.done').waitFor();
  check((await page.locator('.item-sub').innerText()).includes('부모가 대신 찍었습니다'), '부모가 찍은 도장으로 표시된다');
  await shot('8-history-stamped');
  await tab('오늘');
  await page.locator('.count').waitFor();
  check(await page.locator('.item-title', { hasText: '수학 문제집 16~19쪽' }).count() === 1, '오늘 문제집 범위가 16~19쪽으로 넘어갔다');

  // 6. 설정: 아이 비밀번호 다시 정하기, 메일 알림, 초대 코드, 부모 계정
  await tab('설정');
  await shot('9-settings');
  await noOverflow('설정 탭');
  await page.getByLabel('비밀번호 다시 정하기').fill('new-pw-9');
  await page.getByRole('button', { name: '비밀번호 바꾸기', exact: true }).click();
  await page.locator('#flash:not([hidden])', { hasText: '비밀번호를 바꿨습니다' }).waitFor();
  check((await send(kidPage, 'GET', '/api/kid/me')).status === 401, '비밀번호를 바꾸면 아이 기기의 로그인이 풀린다');
  check((await send(kidPage, 'POST', '/api/kid/login', { loginId, password: 'new-pw-9' })).status === 200, '새 비밀번호로 로그인된다');
  // 주소를 넣지 않고 시험 메일을 누르면 무엇이 빠졌는지, 넣은 뒤에는 관리자에게 물어야 할 일인지 알려 준다(실제 메일은 나가지 않는다).
  check(await page.locator('#mail-not-ready').count() === 1, '지메일이 연결되지 않았으면 아직 메일이 나가지 않는다고 알려 준다');
  check(await page.getByLabel('복사한 16글자').count() === 0, '부모 화면에는 지메일을 연결하는 칸이 없다');
  await page.getByRole('button', { name: '시험 메일 보내기' }).click();
  await page.locator('#flash:not([hidden])', { hasText: '받을 메일 주소' }).waitFor();
  await page.getByLabel('받을 메일 주소 1').fill('mom@test.invalid');
  await page.locator('#mail-card').getByRole('button', { name: '저장', exact: true }).click();
  await page.locator('#flash:not([hidden])', { hasText: '저장했습니다' }).waitFor();
  await page.getByRole('button', { name: '시험 메일 보내기' }).click();
  await page.locator('#flash:not([hidden])', { hasText: '지메일을 연결해야 합니다' }).waitFor();
  check(sql("SELECT COUNT(*) AS n FROM mail_log")[0].n === 0, '지메일이 연결되지 않았으면 메일 기록이 남지 않는다');
  await page.locator('#mail-card').screenshot({ path: `${SHOTS}/${tag}-10-mail-card.png` });
  await page.getByRole('button', { name: /^초대 코드 (새로 )?만들기$/ }).click();
  await page.locator('#flash:not([hidden])', { hasText: '초대 코드를 만들었습니다' }).waitFor();
  check(/^[2-9A-Z]{8}$/.test(await page.locator('#invite-code').innerText()), '초대 코드 8글자가 보인다');
  await page.locator('#parents-card').screenshot({ path: `${SHOTS}/${tag}-10b-parents-card.png` });
  await send(page, 'PUT', '/api/parent/settings', { mailTo: [] });

  // 7. EBS 탭: 학년을 넣을 때 자동 배정된 강의가 보이고, 요일을 옮기거나 강좌를 넣어 적용할 수 있다.
  await tab('EBS');
  await page.locator('.task-title', { hasText: next.title }).first().waitFor();
  check(await page.getByText(`0/${next.lectures}강`).count() >= 1, `자동으로 배정된 강의는 다음 학기 과정이다: ${next.title}, 진행 0/${next.lectures}강`);
  await shot('11-ebs');
  await noOverflow('EBS 탭');
  // 비공개 릴레이가 켜진 아이폰으로 보면 끄는 차례가 나오고, 설정 앱에서 끄고 돌아오면 사라진다.
  const relay = page.locator('#relay');
  check(await relay.count() === 0, '비공개 릴레이가 켜져 있지 않으면 안내가 없다');
  let hidden = true;
  await page.route('**/api/net', (r) => r.fulfill({ json: { hidden } }));
  const back = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await back();
  await relay.waitFor({ timeout: 5000 });
  check((await relay.innerText()).includes('비공개 릴레이 끄기'), '비공개 릴레이가 켜져 있으면 끄는 차례를 보여 준다');
  await noOverflow('비공개 릴레이 안내');
  await shot('11a-ebs-relay');
  hidden = false;
  await back();
  await relay.waitFor({ state: 'detached' });
  await page.unroute('**/api/net');
  // 우리 서버가 답하지 못하면 켜져 있다고 하지 않는다.
  await page.route('**/api/net', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '알 수 없는 답' }));
  await Promise.all([page.waitForResponse('**/api/net'), back()]);
  await page.waitForTimeout(200);
  check(await relay.count() === 0, '확인하지 못했을 때는 안내를 띄우지 않는다');
  await page.unroute('**/api/net');
  // 탭을 빨리 바꿔도, 늦게 온 앞 탭의 내용이 지금 탭을 덮거나 다시 불러오는 일을 가로채지 않는다.
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route('**/api/parent/curriculum?*', async (r) => { await held; await r.continue(); });
  await page.getByRole('navigation').getByRole('button', { name: 'EBS', exact: true }).click();
  await tab('오늘');
  await Promise.all([page.waitForResponse('**/api/parent/curriculum?*'), release()]);
  await page.waitForTimeout(200);
  check(await page.getByRole('button', { name: '제안 받기' }).count() === 0, '늦게 온 EBS 탭이 오늘 탭을 덮지 않는다');
  const again = page.waitForRequest('**/api/parent/overview', { timeout: 2000 }).then(() => true, () => false);
  await back();
  check(await again, '그 뒤에도 오늘 탭은 다시 볼 때마다 새로 불러온다');
  await page.unroute('**/api/parent/curriculum?*');
  await tab('EBS');
  await page.locator('.task-title', { hasText: next.title }).first().waitFor();
  const choices = await page.getByLabel('과정').locator('option').allInnerTexts();
  check(choices.length === 2 && /^\d학년 [12]학기 예습$/.test(choices[0]) && /^5학년 [12]학기 복습$/.test(choices[1]), `과정을 실제 학년과 학기로 고른다: ${choices.join(' / ')}`);
  await page.getByLabel('과정').selectOption('review');
  check(await page.getByText(/주 7번 · 약 8주 뒤\(\d+월 \d+일쯤\) 끝납니다/).count() >= 1, '강좌마다 주간 횟수와 끝나는 때가 보인다');
  await page.getByLabel('평일 강의 수').selectOption('2');
  await page.getByRole('button', { name: '제안 받기' }).click();
  await page.locator('#flash:not([hidden])', { hasText: '제안을 불러왔습니다' }).waitFor();
  check(await page.getByRole('button', { name: new RegExp(`^${past.title} .요일$`), pressed: true }).count() === 4, '평일 2개, 주말 1개로 받으면 국어는 주 4번이 된다');
  await shot('11b-ebs-two-a-day');
  await page.getByLabel('평일 강의 수').selectOption('');
  await page.locator('.task-title', { hasText: past.title }).waitFor();
  await page.getByRole('button', { name: '되돌리기' }).click();
  await page.locator('.task-title', { hasText: past.title }).waitFor({ state: 'detached' });
  await page.getByLabel('학년', { exact: true }).selectOption('5');
  await page.getByLabel('과목').selectOption('영어');
  await page.getByRole('button', { name: '강좌 찾기' }).click();
  await page.getByLabel('강좌 고르기').selectOption({ label: '니콜쌤의 기적의 초등 필수 영단어1 (48강)' });
  await page.getByRole('button', { name: '계획에 넣기' }).click();
  await page.getByRole('button', { name: `${next.title} 수요일` }).click();
  await shot('12-ebs-edit');
  await page.getByRole('button', { name: '이대로 적용' }).click();
  await page.locator('#flash:not([hidden])', { hasText: '주간 계획을 적용했습니다' }).waitFor();
  const ebsTasks = sql(`SELECT title, weekdays FROM tasks WHERE kid_id = ${kidId} AND kind = 'ebs' AND active = 1 ORDER BY sort, id`);
  check(ebsTasks.length === 6 && ebsTasks.some((t) => t.title.includes('영단어1')), '강좌를 넣어 적용하면 EBS 과제가 6개가 된다');
  check(ebsTasks.find((t) => t.title === next.title).weekdays === '1,2,4,5,6,7', '국어 강의에서 수요일이 빠지고 주말은 그대로다');
  await shot('13-ebs-applied');

  // 14. 학년이 없는 아이: EBS 탭은 안내만 보여 주고, 설정에서 학년을 넣으면 강의가 자동으로 배정된다
  const lateId = `e2e_q${width}_${Date.now().toString(36).slice(-5)}`;
  await send(page, 'PUT', '/api/parent/settings', { signupOpen: true });
  const codeNow = familyCode();
  const late = await send(kidPage, 'POST', '/api/kid/signup', { loginId: lateId, password: 'pw12', name: '다솜', familyCode: codeNow });
  check(late.status === 200, '학년을 고르지 않은 아이가 한 명 더 가입한다');
  const lateKid = sql(`SELECT id FROM kids WHERE login_id = '${lateId}'`)[0].id;
  await page.reload();
  await page.getByRole('navigation').waitFor();
  await tab('EBS');
  await page.getByRole('group', { name: '아이 고르기' }).getByRole('button', { name: '다솜' }).click();
  await page.getByText('학년이 정해져야 제안을 받을 수 있습니다').waitFor();
  check(await page.getByRole('button', { name: '제안 받기' }).count() === 0, '학년이 없으면 제안 받기 단추가 없다');
  await shot('14-ebs-no-grade');
  await tab('설정');
  const lateRow = page.locator('.kidrow', { hasText: `아이디 ${lateId}` });
  await lateRow.getByLabel('학년').selectOption('1');
  await lateRow.getByRole('button', { name: '이름·학년 저장' }).click();
  await page.locator('#flash:not([hidden])', { hasText: 'EBS 강의 3개' }).waitFor();
  check(sql(`SELECT COUNT(*) AS n FROM tasks WHERE kid_id = ${lateKid} AND kind = 'ebs' AND active = 1`)[0].n === 3, '부모가 학년을 넣자 강의 3개가 배정됐다');
  check((await send(page, 'DELETE', `/api/parent/kids/${lateKid}`)).status === 200, '확인용으로 만든 아이를 지웠다');

  await kidContext.close();
  await context.close();
}

const browser = await chromium.launch();
await run(browser, { width: 390, height: 844, kidName: '가람' });
await run(browser, { width: 820, height: 1180, kidName: '나래' });
await browser.close();
finish();
