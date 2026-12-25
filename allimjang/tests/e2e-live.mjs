// 배포된 앱에서 처음 설정부터 아이 가입, 도장, 알리기, 부모 확인, 계정 지우기까지 한 번 눌러 보는 확인 스크립트.
// 아직 부모 비밀번호를 정하지 않은 앱에서만 쓴다(설치 코드를 한 번 쓴다). 끝난 뒤 부모 비밀번호를 지워 처음 상태로 되돌려야 한다.
// 실행: BASE=<앱 주소> SETUP_CODE=<설치 코드> node tests/e2e-live.mjs   (주소와 코드는 파일에 적지 않는다)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE;
const SETUP_CODE = process.env.SETUP_CODE;
if (!BASE || !SETUP_CODE) { console.error('BASE 와 SETUP_CODE 를 환경 변수로 넣어 주세요'); process.exit(2); }
const SHOTS = process.env.SHOTS || new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const KID = { name: '가람', loginId: `e2e_live_${Date.now().toString(36).slice(-5)}`, password: 'pw-' + randomUUID().slice(0, 8) };
const PARENT_PW = randomUUID() + randomUUID(); // 한 번 쓰고 버리는 비밀번호. 어디에도 남기지 않는다.

const problems = [];
const check = (cond, what) => { if (!cond) { problems.push('확인 실패: ' + what); console.log('  ✗ ' + what); } else console.log('  ✓ ' + what); };
function watch(page, who) {
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource: the server responded with a status of 40[01]/.test(m.text())) return;
    // 지운 뒤 사진이 없어졌는지 일부러 불러 보는 404는 문제로 세지 않는다.
    if (/status of 404/.test(m.text()) && (m.location().url || '').includes('/api/photo/')) return;
    problems.push(`${who} console: ${m.text()} ${m.location().url || ''}`);
  });
  page.on('pageerror', (e) => problems.push(`${who} pageerror: ${e.message}`));
}
const send = (page, method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(p, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}, [method, path, body]);

const browser = await chromium.launch();
try {
  const parentCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const parent = await parentCtx.newPage();
  watch(parent, 'parent');
  parent.on('dialog', (d) => (d.type() === 'prompt' ? d.accept(KID.name) : d.accept()));
  const shot = (page, label) => page.screenshot({ path: `${SHOTS}/live-${label}.png`, fullPage: true });
  const tab = async (name) => {
    await parent.getByRole('navigation').getByRole('button', { name, exact: true }).click();
    await parent.locator('.loading').waitFor({ state: 'detached' });
  };

  console.log('\n[1] 부모: 처음 설정');
  const first = await parent.goto(BASE + '/parent/');
  check(first.status() === 200 && /script-src 'self'/.test(first.headers()['content-security-policy'] || ''), '부모 화면이 보호 머리말과 함께 열린다');
  await parent.locator('form.card').waitFor();
  if (!(await parent.getByLabel('설치 코드').count())) throw new Error('이미 부모 비밀번호가 정해져 있어 이 확인을 돌릴 수 없습니다');
  await parent.getByLabel('설치 코드').fill(SETUP_CODE);
  await parent.getByLabel('새 비밀번호', { exact: true }).fill(PARENT_PW);
  await parent.getByLabel('새 비밀번호 한 번 더').fill(PARENT_PW);
  await parent.getByRole('button', { name: '설정 마치기' }).click();
  await parent.getByRole('navigation').waitFor();
  check(true, '설치 코드로 부모 비밀번호를 정했다');
  const settings = await send(parent, 'GET', '/api/parent/settings');
  check(settings.status === 200 && /^[A-Z0-9]{6}$/.test(settings.data.familyCode), '가족 코드가 6글자로 만들어져 있다');
  check(settings.data.kids.length === 0, '아직 가입한 아이가 없다');
  const cookies = await parentCtx.cookies();
  const session = cookies.find((c) => c.name === '__Host-parent');
  check(session && session.httpOnly && session.secure && session.sameSite === 'Lax' && session.path === '/', `부모 쿠키는 HttpOnly·Secure·SameSite=Lax 이다 (${session && [session.httpOnly, session.secure, session.sameSite].join('/')})`);

  console.log('\n[2] 아이: 가입하고 학년 고르기');
  const kidCtx = await browser.newContext({ viewport: { width: 600, height: 960 }, deviceScaleFactor: 1 });
  await kidCtx.route('https://primary.ebs.co.kr/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>EBS</p>' }));
  const kid = await kidCtx.newPage();
  watch(kid, 'kid');
  await kid.goto(BASE + '/');
  await kid.getByRole('button', { name: '알림장 펴기' }).waitFor();
  check((await send(kid, 'GET', '/api/parent/settings')).status === 401, '아이 기기에서는 부모 API가 막혀 있다');
  await kid.getByRole('button', { name: /처음 왔어요/ }).click();
  await kid.getByLabel('이름').fill(KID.name);
  await kid.getByLabel('아이디').fill(KID.loginId);
  await kid.locator('input[name="password"]').fill(KID.password);
  await kid.locator('input[name="password2"]').fill(KID.password);
  await kid.getByLabel('가족 코드').fill(settings.data.familyCode);
  await kid.getByRole('button', { name: '가입하기' }).click();
  await kid.getByRole('heading', { name: '몇 학년인가요?' }).waitFor();
  await kid.getByRole('button', { name: '5학년', exact: true }).click();
  await kid.getByRole('button', { name: '5학년으로 시작하기' }).click();
  await kid.locator('.streak').waitFor();
  check(true, '가입하고 5학년을 골랐다');

  console.log('\n[3] 부모: 과제 넣기, EBS 자동 배정 확인');
  await parent.reload();
  await parent.getByRole('navigation').waitFor();
  await tab('과제');
  await parent.getByRole('button', { name: '과제 추가' }).click();
  await parent.getByLabel('과제 이름').fill('일기 쓰기');
  for (const day of ['토요일', '일요일']) await parent.getByRole('button', { name: day, exact: true }).click();
  await parent.getByRole('button', { name: '저장' }).click();
  await parent.locator('.task-title', { hasText: '일기 쓰기' }).waitFor();
  const kidId = (await send(parent, 'GET', '/api/parent/settings')).data.kids.find((k) => k.loginId === KID.loginId).id;
  const photoTask = await send(parent, 'POST', '/api/parent/tasks', { kid: kidId, kind: 'plain', title: '받아쓰기 연습', subject: '국어', weekdays: [1, 2, 3, 4, 5, 6, 7], proof: 'photo' });
  check(photoTask.status === 200, '사진 인증 과제를 넣었다');
  await tab('EBS');
  await parent.locator('.task-title', { hasText: '만점왕 국어 5-2' }).first().waitFor();
  check((await send(parent, 'GET', `/api/parent/curriculum?kid=${kidId}`)).data.current.length === 5, '학년을 넣자 EBS 강의 5개가 배정됐다');
  await shot(parent, 'parent-ebs');

  console.log('\n[4] 아이: 과제마다 도장 찍고 알리기');
  await kid.reload();
  await kid.locator('.streak').waitFor();
  const rows = kid.locator('.row');
  const total = await rows.count();
  check(total >= 2, `오늘 과제 ${total}개가 보인다`);
  let ebsSeen = 0;
  for (let i = 0; i < total; i += 1) {
    const row = rows.nth(i);
    const title = (await row.locator('.task').innerText()).split('\n')[0];
    await row.locator('.task').click();
    const ticket = kid.locator('#ticket');
    if (await ticket.count()) {
      // EBS 과제는 수업 입장권 화면이 열린다.
      ebsSeen += 1;
      const go = ticket.getByRole('link', { name: '강의 보러 가기' });
      const href = await go.getAttribute('href');
      check(href.startsWith('https://primary.ebs.co.kr/course/view?courseId='), `EBS 열기 주소가 EBS 초등이다 (${title})`);
      check((await ticket.locator('.t-names').innerText()).trim().length > 0, `입장권에 강의 이름이 적혀 있다 (${title})`);
      if (ebsSeen === 1) await shot(kid, 'kid-ticket');
      // 강의를 보러 가야 소감 칸이 나온다(확인 중에는 실제 EBS에 접속하지 않는다).
      const [lecture] = await Promise.all([kidCtx.waitForEvent('page'), go.click()]);
      await lecture.close();
      await ticket.getByLabel('한 줄 소감').fill('<b>굵게</b> 재미있었다');
      await ticket.getByRole('button', { name: '도장 찍기' }).click();
    } else if (await row.locator('input[type=file]').count()) {
      await row.locator('input[type=file]').first().setInputFiles(`${SHOTS}/live-parent-ebs.png`);
    }
    await row.locator('.task[aria-pressed="true"]').waitFor();
    check(true, `"${title}" 도장`);
  }
  // 그림은 화면에 들어올 때 불러오므로(loading=lazy) 보이게 한 뒤 다 받을 때까지 기다린다.
  const thumb = kid.locator('.thumb').first();
  await thumb.scrollIntoViewIfNeeded();
  const loaded = await thumb.evaluate((img) => new Promise((resolve) => {
    const done = () => resolve(img.naturalWidth > 0);
    if (img.complete) done(); else { img.addEventListener('load', done); img.addEventListener('error', () => resolve(false)); setTimeout(() => resolve(false), 15000); }
  }));
  check(loaded, '올린 사진의 작은 그림이 보인다(사진 저장소 동작)');
  check(await kid.locator('b').count() === 0, '소감의 꺾쇠는 글자 그대로 보인다');
  await shot(kid, 'kid-all-done');
  await kid.locator('#report').click();
  await kid.getByText('엄마 아빠에게 알렸어요').waitFor();
  check(true, '다 했다고 알렸다');
  await shot(kid, 'kid-reported');

  console.log('\n[5] 부모: 오늘·기록·EBS 확인');
  await tab('오늘');
  await parent.locator('.count').waitFor();
  check((await parent.locator('.count').innerText()).replace(/\s/g, '') === `${total}/${total}`, `오늘 탭에 ${total}/${total} 로 보인다`);
  check(await parent.locator('.thumb img, img.thumb, .thumb').first().count() === 1, '인증 사진의 작은 그림이 있다');
  const overview = await send(parent, 'GET', '/api/parent/overview');
  const mine = overview.data.kids.find((k) => k.id === kidId);
  check(mine.status === 'reported' && mine.done === total, '부모 화면 자료에 알림 완료로 기록됐다');
  const photoItem = mine.items.find((i) => i.title === '받아쓰기 연습');
  const photo = await parent.evaluate(async (id) => { const r = await fetch(`/api/photo/${id}`); return { status: r.status, type: r.headers.get('Content-Type'), cache: r.headers.get('Cache-Control') }; }, photoItem.id);
  check(photo.status === 200 && /^image\//.test(photo.type) && /no-store/.test(photo.cache), '부모는 인증 사진을 볼 수 있고 저장되지 않는다');
  await shot(parent, 'parent-today');
  await tab('기록');
  check(await parent.getByText('참', { exact: true }).count() >= 1, '기록 달력에 오늘이 다 한 날로 보인다');
  if (ebsSeen > 0) {
    const current = (await send(parent, 'GET', `/api/parent/curriculum?kid=${kidId}`)).data.current;
    check(current.filter((c) => c.done === 1).length === ebsSeen, `EBS 강의 ${ebsSeen}개의 진도가 1강으로 올라갔다`);
  } else console.log('  (오늘은 EBS 강의가 없는 요일이라 진도 확인은 건너뜀)');

  console.log('\n[6] 권한 확인과 정리');
  const anon = await (await browser.newContext()).newPage();
  await anon.goto(BASE + '/');
  check((await anon.evaluate(async (id) => (await fetch(`/api/photo/${id}`)).status, photoItem.id)) === 401, '로그인하지 않으면 사진을 볼 수 없다');
  check((await send(anon, 'GET', '/api/parent/overview')).status === 401, '로그인하지 않으면 부모 자료를 볼 수 없다');
  await tab('설정');
  await parent.getByRole('button', { name: '계정 지우기' }).click();
  await parent.getByText('아직 가입한 아이가 없습니다').waitFor();
  check((await send(parent, 'GET', '/api/parent/settings')).data.kids.length === 0, '확인용 아이 계정을 부모 화면에서 지웠다');
  check((await send(kid, 'GET', '/api/kid/me')).status === 401, '지운 계정은 아이 기기에서도 로그인이 풀린다');
  check((await parent.evaluate(async (id) => (await fetch(`/api/photo/${id}`)).status, photoItem.id)) === 404, '계정을 지우면 사진도 지워진다');
  await parent.getByRole('button', { name: '로그아웃' }).click();
  await parent.locator('form.card').waitFor();
  check((await send(parent, 'GET', '/api/parent/settings')).status === 401, '로그아웃하면 부모 자료가 막힌다');
} catch (e) {
  problems.push('중단: ' + e.message.split('\n')[0]);
} finally {
  await browser.close();
}
console.log(problems.length ? `\n문제 ${problems.length}건:\n- ${problems.join('\n- ')}` : '\n문제 없음');
process.exit(problems.length ? 1 : 0);
