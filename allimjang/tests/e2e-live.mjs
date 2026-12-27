// 세 화면을 이어서 끝까지 눌러 본다: 관리자 처음 설정 → 가정 신청·승인 → 아이 가입과 도장 → 배우자 초대 → 멈추기 → 가정 지우기.
// 준비와 실행은 run-e2e.mjs 가 한다. 빈 데이터베이스에서 시작해야 한다.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { BOX } from './helpers/smtp.mjs';
import { BASE, SHOTS, sql, send, makeLog, pretendEbs, shoot, overflow } from './helpers/e2e.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const { problems, check, watch, finish } = makeLog({ expected: [400, 401, 403] });
const ADMIN_PW = randomUUID().slice(0, 8); // 한 번 쓰고 버리는 비밀번호. 가장 짧은 8글자로 확인한다
const MOM = { loginId: 'garam_mom', password: randomUUID() };
const DAD = { loginId: 'garam_dad', password: randomUUID() };
const KID = { name: '가람', loginId: 'garam', password: 'pw-1234' };

const browser = await chromium.launch();
async function device(name, width = 390, height = 844) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await pretendEbs(ctx);
  const page = await ctx.newPage();
  watch(page, name);
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? d.message().match(/"([^"]+)"/)?.[1] || '' : undefined));
  return page;
}
const tab = async (page, name) => {
  await page.getByRole('navigation').getByRole('button', { name, exact: name !== '가정' }).click();
  await page.locator('.loading').waitFor({ state: 'detached' });
};
const flash = (page, words) => page.locator('#flash:not([hidden])', { hasText: words }).waitFor();
const shot = async (page, label) => { await shoot(page, `live-${label}`); check(await overflow(page) <= 0, `${label}: 옆으로 넘치지 않는다`); };

async function apply(page, familyName, who, note) {
  await page.goto(BASE + '/parent/');
  await page.getByRole('button', { name: '새 가정 신청하기' }).click();
  await page.getByLabel('가정 이름').fill(familyName);
  await page.getByLabel('관리자에게 한마디').fill(note);
  await page.getByLabel('아이디').fill(who.loginId);
  await page.getByLabel('비밀번호', { exact: true }).fill(who.password);
  await page.getByLabel('비밀번호 한 번 더').fill(who.password);
}

try {
  console.log('\n[1] 관리자: 처음 설정');
  const admin = await device('admin');
  const first = await admin.goto(BASE + '/admin/');
  check(first.status() === 200 && /script-src 'self'/.test(first.headers()['content-security-policy'] || ''), '관리자 화면이 보호 머리말과 함께 열린다');
  await admin.getByLabel('관리자 설치 코드').fill('WRONGCODE2');
  await admin.getByLabel('관리자 비밀번호', { exact: true }).fill(ADMIN_PW);
  await admin.getByLabel('관리자 비밀번호 한 번 더').fill(ADMIN_PW);
  await admin.getByRole('button', { name: '설정 마치기' }).click();
  await flash(admin, '설치 코드가 맞지 않아요');
  await shot(admin, 'admin-1-setup');
  await admin.getByLabel('관리자 설치 코드').fill(sql("SELECT value FROM settings WHERE key = 'admin_setup_code'")[0].value.toLowerCase());
  await admin.getByRole('button', { name: '설정 마치기' }).click();
  await admin.getByRole('navigation').waitFor();
  await admin.getByText('기다리는 신청이 없습니다').waitFor();
  check(sql("SELECT COUNT(*) AS n FROM settings WHERE key = 'admin_setup_code'")[0].n === 0, '설정을 마치면 설치 코드가 지워진다');
  const session = (await admin.context().cookies()).find((c) => c.name === '__Host-admin');
  check(session && session.httpOnly && session.secure && session.sameSite === 'Lax' && session.path === '/', '관리자 쿠키는 HttpOnly·Secure·SameSite=Lax 이다');

  console.log('\n[2] 부모: 새 가정 신청, 관리자: 승인과 거절');
  const mom = await device('mom');
  await mom.goto(BASE + '/parent/');
  await mom.getByRole('button', { name: '새 가정 신청하기' }).waitFor();
  await shot(mom, 'parent-1-login');
  await apply(mom, '가람네', MOM, '가람이 엄마입니다. 어제 통화했어요');
  await mom.getByRole('button', { name: '신청하기', exact: true }).click();
  await flash(mom, '동의해야');
  check(sql('SELECT COUNT(*) AS n FROM families')[0].n === 0, '개인정보 안내에 동의하지 않으면 신청되지 않는다');
  await shot(mom, 'parent-2-apply');
  await mom.getByLabel(/안내를 읽었습니다/).check();
  await mom.getByRole('button', { name: '신청하기', exact: true }).click();
  await mom.locator('.closed[data-status="pending"]').waitFor();
  await shot(mom, 'parent-3-pending');
  const other = await device('other', 820, 1180);
  await apply(other, '다솜네', { loginId: 'dasom_mom', password: randomUUID() }, '누구인지 적지 않은 신청');
  await other.getByLabel(/안내를 읽었습니다/).check();
  await shot(other, 'parent-2-apply-tablet');
  await other.getByRole('button', { name: '신청하기', exact: true }).click();
  await other.locator('.closed[data-status="pending"]').waitFor();

  await admin.reload();
  await admin.locator('.request').nth(1).waitFor();
  check((await admin.locator('#waiting').innerText()) === '2', '관리자 화면의 탭에 기다리는 신청 수가 보인다');
  await shot(admin, 'admin-2-requests');
  await admin.locator('.request', { hasText: '다솜네' }).getByRole('button', { name: '거절' }).click();
  await admin.locator('#rejected').waitFor();
  await admin.locator('.request', { hasText: '가람네' }).getByRole('button', { name: '승인' }).click();
  await admin.locator('#homes .home', { hasText: '가람네' }).waitFor();
  check((await admin.locator('#seats').innerText()).replace(/\s/g, '') === '가정1/12', '관리자 화면 위에 가정 수와 상한이 보인다');
  await other.getByRole('button', { name: '다시 확인' }).click();
  await other.locator('.closed[data-status="rejected"]').waitFor();
  await shot(other, 'parent-3-rejected-tablet');
  await mom.getByRole('button', { name: '다시 확인' }).click();
  await mom.getByRole('navigation').waitFor();
  check(true, '승인된 부모는 다시 로그인하지 않고 화면이 열리고, 거절된 부모는 거절이 보인다');

  console.log('\n[3] 아이: 가입하고 학년 고르기, 부모: 과제 넣기');
  const settings = (await send(mom, 'GET', '/api/parent/settings')).data;
  const kid = await device('kid', 600, 960);
  await kid.goto(BASE + '/');
  await kid.getByRole('button', { name: /처음 왔어요/ }).click();
  await kid.getByLabel('이름').fill(KID.name);
  await kid.getByLabel('아이디').fill(KID.loginId);
  await kid.locator('input[name="password"]').fill(KID.password);
  await kid.locator('input[name="password2"]').fill(KID.password);
  await kid.getByLabel('가족 코드').fill(settings.familyCode);
  await kid.getByRole('button', { name: '가입하기' }).click();
  await kid.getByRole('heading', { name: '몇 학년인가요?' }).waitFor();
  await kid.getByRole('button', { name: '5학년', exact: true }).click();
  await kid.getByRole('button', { name: '5학년으로 시작하기' }).click();
  await kid.locator('.streak').waitFor();
  for (const path of ['/api/parent/settings', '/api/admin/families']) check((await send(kid, 'GET', path)).status === 401, `아이 기기에서는 ${path} 가 막혀 있다`);
  const kidId = (await send(mom, 'GET', '/api/parent/settings')).data.kids[0].id;
  const photoTask = await send(mom, 'POST', '/api/parent/tasks', { kid: kidId, kind: 'plain', title: '받아쓰기 연습', subject: '국어', weekdays: [1, 2, 3, 4, 5, 6, 7], proof: 'photo' });
  check(photoTask.status === 200 && (await send(mom, 'GET', `/api/parent/curriculum?kid=${kidId}`)).data.current.length === 5, '사진 과제를 넣었고, EBS 강의 5개가 자동으로 배정돼 있다');

  console.log('\n[4] 아이: 과제마다 도장 찍고 알리기');
  await kid.reload();
  await kid.locator('.streak').waitFor();
  const rows = kid.locator('.row');
  const total = await rows.count();
  for (let i = 0; i < total; i += 1) {
    const row = rows.nth(i);
    await row.locator('.task').click();
    const ticket = kid.locator('#ticket');
    if (await ticket.count()) {
      const [lecture] = await Promise.all([kid.context().waitForEvent('page'), ticket.getByRole('link', { name: '강의 보러 가기' }).click()]);
      await lecture.close();
      const start = ticket.getByRole('button', { name: '퀴즈 풀기' });
      await start.or(ticket.getByRole('button', { name: '도장 찍기' })).waitFor();
      const quiz = await start.count() > 0; // 어느 달에 돌리는지에 따라 퀴즈가 없는 강좌일 수도 있다
      const form = quiz ? kid.locator('#quiz') : ticket;
      if (quiz) {
        await kid.route('**/quiz', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue(); }); // 서버 답이 늦게 오는 날에도 통과해야 한다
        await start.click();
        // 두 번 두드림을 막느라 새 화면이 나온 바로 뒤의 누름은 받지 않는다. 단추가 나타난 뒤부터 잠깐 기다렸다 누른다.
        for (let n = 0; n < 3; n += 1) {
          for (const at of ['.q-pick:enabled', '#q-next']) { const b = form.locator(at).first(); await b.waitFor(); await kid.waitForTimeout(600); await b.click(); }
        }
      }
      await form.getByLabel('한 줄 소감').fill('<b>굵게</b> 재미있었다');
      if (quiz) await kid.waitForTimeout(600);
      await form.getByRole('button', { name: '도장 찍기' }).click();
    } else await row.locator('input[type=file]').first().setInputFiles(`${SHOTS}/live-parent-1-login.png`);
    await row.locator('.task[aria-pressed="true"]').waitFor();
  }
  await kid.locator('#report').click();
  await kid.getByText('엄마 아빠에게 알렸어요').waitFor();
  check(total >= 3, `과제 ${total}개에 도장을 찍고 알렸다`);
  await mom.reload();
  await mom.locator('.count').waitFor();
  check((await mom.locator('.count').innerText()).replace(/\s/g, '') === `${total}/${total}`, '부모의 오늘 탭에 모두 끝낸 것으로 보인다');
  check(await mom.locator('.item-note', { hasText: '재미있었다' }).count() > 0, '아이의 소감은 부모 화면에서 보인다');
  const photoId = (await send(mom, 'GET', '/api/parent/overview')).data.kids[0].items.find((i) => i.title === '받아쓰기 연습').id;
  const photoStatus = (page) => page.evaluate(async (id) => (await fetch(`/api/photo/${id}`)).status, photoId);
  check(await photoStatus(mom) === 200, '인증 사진을 부모가 볼 수 있다');
  check(await photoStatus(admin) === 401 && await photoStatus(other) === 403, '관리자와 승인받지 못한 부모는 그 사진을 볼 수 없다');

  console.log('\n[5] 배우자 초대, 임시 비밀번호');
  await tab(mom, '설정');
  await mom.getByRole('button', { name: '초대 코드 만들기' }).click();
  const invite = await mom.locator('#invite-code').innerText();
  const dad = await device('dad');
  await dad.goto(BASE + '/parent/');
  await dad.getByRole('button', { name: '초대 코드로 들어오기' }).click();
  await dad.getByLabel('초대 코드').fill(invite.toLowerCase());
  await dad.getByLabel('내 아이디').fill(DAD.loginId);
  await dad.getByLabel('비밀번호', { exact: true }).fill(DAD.password);
  await dad.getByLabel('비밀번호 한 번 더').fill(DAD.password);
  await shot(dad, 'parent-4-join');
  await dad.getByRole('button', { name: '들어가기', exact: true }).click();
  await dad.locator('.count').waitFor();
  check((await dad.locator('.kid-name').innerText()).includes(KID.name), '배우자는 승인을 기다리지 않고 같은 아이를 본다');
  await tab(dad, '설정');
  check(await dad.getByRole('button', { name: '우리 가정 지우기' }).count() === 0 && await dad.getByRole('button', { name: '부모 계정 지우기' }).count() === 0, '대표가 아닌 부모에게는 지우기 단추가 없다');
  await mom.reload();
  await mom.getByRole('navigation').waitFor();
  await tab(mom, '설정');
  check(await mom.locator('#invite-code').count() === 0, '쓴 초대 코드는 사라진다');
  await shot(mom, 'parent-5-settings');
  await mom.getByLabel('임시 비밀번호 정하기').fill('temporary-1');
  await mom.getByRole('button', { name: '임시 비밀번호로 바꾸기' }).click();
  await flash(mom, '임시 비밀번호를 정했습니다');
  await tab(dad, '오늘').catch(() => {});
  await dad.getByLabel('아이디').waitFor();
  check(true, '임시 비밀번호를 정하면 그 부모는 로그인 화면으로 돌아간다');
  await dad.getByLabel('아이디').fill(DAD.loginId);
  await dad.getByLabel('비밀번호').fill('temporary-1');
  await dad.getByRole('button', { name: '들어가기', exact: true }).click();
  await dad.getByRole('heading', { name: '새 비밀번호 정하기' }).waitFor();
  await shot(dad, 'parent-6-new-password');
  await dad.getByLabel('임시 비밀번호', { exact: true }).fill('temporary-1');
  await dad.getByLabel('새 비밀번호', { exact: true }).fill(DAD.password);
  await dad.getByLabel('새 비밀번호 한 번 더').fill(DAD.password);
  await dad.getByRole('button', { name: '바꾸고 들어가기' }).click();
  await dad.getByRole('navigation').waitFor();
  await tab(dad, '설정');
  check(await dad.locator('.events', { hasText: '비밀번호를 다시 정함(garam_dad, 정한 사람 garam_mom)' }).count() === 1, '누가 비밀번호를 다시 정했는지 접속 기록에 보인다');

  console.log('\n[6] 관리자: 운영 설정, 멈추기와 다시 쓰기');
  const board = await device('admin-tablet', 820, 1180);
  await board.goto(BASE + '/admin/');
  await board.getByLabel('관리자 비밀번호').fill(ADMIN_PW);
  await board.getByRole('button', { name: '들어가기' }).click();
  await board.locator('#homes .home').waitFor();
  await board.locator('#homes').getByRole('button', { name: '임시 비밀번호' }).click();
  await shot(board, 'admin-3-homes-tablet');
  check(!(await board.locator('#app').innerText()).includes('재미있었다') && !(await board.locator('#homes').innerText()).replaceAll('가람네', '').includes(KID.name), '관리자 화면에는 아이 이름과 소감이 없다');
  await tab(admin, '운영 설정');
  check(await admin.locator('#max-warning').isHidden(), '상한이 12곳이면 메일 주의 문구가 없다');
  await admin.getByLabel('함께 쓸 수 있는 가정 수').fill('20');
  check(await admin.locator('#max-warning').isVisible(), '상한을 12곳보다 늘리면 메일이 빠질 수 있다고 알려 준다');
  await admin.locator('#apply-card').getByRole('button', { name: '저장' }).click();
  await flash(admin, '저장했습니다');
  // 지메일 연결(구글 대신 가짜 서버가 대답한다): 틀린 암호는 저장하지 않고, 맞으면 시험 메일이 나간다.
  check(await admin.getByRole('link', { name: '구글 화면 열기' }).getAttribute('href') === 'https://myaccount.google.com/apppasswords', '구글 암호 화면으로 가는 단추가 있다');
  await shot(admin, 'admin-4-mail-steps');
  await admin.getByLabel('내 지메일 주소').fill(BOX.user);
  await admin.getByLabel('복사한 16글자').fill('my own password');
  await admin.getByRole('button', { name: '연결하고 시험 메일 받기' }).click();
  await flash(admin, '평소 쓰는 구글 비밀번호가 아니에요');
  await admin.getByLabel('복사한 16글자').fill(BOX.pass.split('').reverse().join(''));
  await admin.getByRole('button', { name: '연결하고 시험 메일 받기' }).click();
  await flash(admin, '구글이 암호를 받아 주지 않았습니다');
  check(sql("SELECT COUNT(*) AS n FROM settings WHERE key = 'mail_pass'")[0].n === 0, '틀린 암호는 저장하지 않는다');
  await admin.getByLabel('복사한 16글자').fill(BOX.pass.match(/.{4}/g).join(' '));
  await admin.getByRole('button', { name: '연결하고 시험 메일 받기' }).click();
  await flash(admin, '연결했습니다');
  await admin.locator('#mail-linked', { hasText: BOX.user }).waitFor();
  const mails = async () => (await fetch(BASE + '/__e2e/mails')).json();
  check((await mails()).length === 1 && (await mails())[0].subject.includes('시험 메일'), '연결하면 시험 메일이 한 통 나간다');
  check(sql("SELECT COUNT(*) AS n FROM settings WHERE value LIKE '%" + BOX.pass + "%'")[0].n === 0, '암호를 그대로 저장하지 않는다');
  await shot(admin, 'admin-4-settings');
  await tab(board, '운영 설정');
  await board.getByRole('button', { name: '암호 다시 넣기' }).click();
  await shot(board, 'admin-4-settings-tablet');
  await tab(board, '가정');
  await tab(admin, '접속 기록');
  check(await admin.locator('.events div').count() >= 3, '관리자 접속 기록에 로그인과 신청이 보인다');
  await shot(admin, 'admin-5-events');
  await board.locator('#homes').getByRole('button', { name: '멈추기' }).click();
  await board.locator('.home.paused').waitFor();
  await mom.evaluate(() => window.scrollTo(0, 0));
  await tab(mom, '오늘').catch(() => {});
  await mom.locator('.closed[data-status="paused"]').waitFor();
  await shot(mom, 'parent-7-paused');
  await kid.reload();
  await kid.locator('#closed').waitFor();
  check(true, '멈추면 부모와 아이 화면에 쓸 수 없다는 안내가 나온다');
  await board.locator('#homes').getByRole('button', { name: '다시 쓰기' }).click();
  await board.locator('.home.paused').waitFor({ state: 'detached' });
  await mom.getByRole('button', { name: '다시 확인' }).click();
  await mom.locator('.count').waitFor();
  await kid.getByRole('button', { name: '다시 열기' }).click();
  await kid.locator('.sent').waitFor();
  check(true, '다시 쓰기를 누르면 그대로 이어진다');

  console.log('\n[7] 대표 부모: 우리 가정 지우기');
  await tab(mom, '설정');
  await mom.getByRole('button', { name: '우리 가정 지우기' }).click();
  await mom.getByRole('button', { name: '새 가정 신청하기' }).waitFor();
  check((await send(kid, 'GET', '/api/kid/me')).status === 401 && (await send(dad, 'GET', '/api/parent/overview')).status === 401, '가정을 지우면 아이와 다른 부모의 로그인도 풀린다');
  for (const table of ['kids', 'tasks', 'days', 'day_items']) check(sql(`SELECT COUNT(*) AS n FROM ${table}`)[0].n === 0, `${table} 표에 남은 것이 없다`);
  await board.reload();
  await board.getByText('아직 쓰는 가정이 없습니다').waitFor();
  await tab(board, '운영 설정');
  await board.getByRole('button', { name: '로그아웃' }).click();
  await board.getByLabel('관리자 비밀번호').waitFor();
  check((await send(board, 'GET', '/api/admin/families')).status === 401, '로그아웃하면 관리자 자료가 막힌다');
} catch (e) {
  problems.push('중단: ' + e.message.split('\n').slice(0, 4).join(' / '));
} finally {
  await browser.close();
}
finish();
