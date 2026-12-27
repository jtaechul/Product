// 화면 확인 스크립트(e2e-*.mjs)가 함께 쓰는 도우미. 로컬 실행기(wrangler dev)와 로컬 데이터베이스에만 쓴다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const ROOT = new URL('../..', import.meta.url).pathname;
export const BASE = process.env.BASE || 'http://localhost:8787';
if (!/^http:\/\/localhost:\d+$/.test(BASE)) { console.error('이 확인은 로컬 실행기에서만 돌립니다(배포된 앱에는 실제 자료가 있습니다)'); process.exit(2); }
export const SHOTS = process.env.SHOTS || new URL('../shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

// 로컬 확인용 데이터베이스에만 쓰는 부모 계정
export const PARENT = { loginId: 'e2e_parent', password: 'local-test-parent-1' };

// 읽기: 로컬 실행기의 데이터베이스 파일을 읽기 전용으로 바로 연다(명령줄 도구는 한 번에 1.5초가 걸리고, 빈 값을 "null" 이라는 글자로 돌려준다).
export const STATE = process.env.E2E_STATE || `${ROOT}.wrangler/state`;
let db = null;
export function sql(command) {
  if (!db) {
    const dir = `${STATE}/v3/d1/miniflare-D1DatabaseObject/`;
    db = new DatabaseSync(dir + readdirSync(dir).find((f) => /^[0-9a-f]{64}\.sqlite$/.test(f)), { readOnly: true });
  }
  return db.prepare(command).all();
}
// 쓰기: 앱과 같은 연결로 보낸다(까닭은 e2e-worker.mjs).
export async function write(...statements) {
  const r = await fetch(`${BASE}/__e2e/write`, { method: 'POST', body: JSON.stringify(statements) });
  if (!r.ok) throw new Error('확인용 자료를 고치지 못했습니다: ' + statements.join('; '));
}
// 실행기를 띄우기 전에 SQL 여러 줄을 넣는다(데이터베이스 파일도 이때 만들어진다).
export function seed(state, statements) {
  mkdirSync(state, { recursive: true });
  const file = `${state}/seed.sql`;
  writeFileSync(file, statements.join(';\n') + ';\n');
  execFileSync('npx', ['wrangler@4.20.0', 'd1', 'execute', 'allimjang', '--local', '--persist-to', state, '--file', file], { cwd: ROOT, stdio: 'ignore' });
}

// 확인할 때만 쓰는 코드는 파일에 적지 않고 실행할 때마다 새로 만든다.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const randomCode = (length) => [...randomBytes(length)].map((b) => ALPHABET[b & 31]).join('');

export const send = (page, method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(p, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}, [method, path, body]);

export const kstDate = (offsetDays = 0) => new Date(Date.now() + 9 * 3600 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);

// 확인용 가정이 없으면 만든다(신청은 화면과 같은 요청으로, 승인은 데이터베이스에서 바로).
export async function ensureParent(page) {
  if ((await send(page, 'POST', '/api/parent/login', PARENT)).status === 200) return;
  const r = await send(page, 'POST', '/api/parent/apply', { ...PARENT, familyName: '가람네', note: '화면 확인', agree: true });
  if (r.status !== 200) throw new Error('확인용 가정을 만들지 못했습니다: ' + JSON.stringify(r.data));
  await write(`UPDATE families SET status = 'active', family_code = '${randomCode(6)}' WHERE id = (SELECT family_id FROM parents WHERE login_id = '${PARENT.loginId}')`);
}
export const familyCode = () => sql(`SELECT family_code AS c FROM families WHERE id = (SELECT family_id FROM parents WHERE login_id = '${PARENT.loginId}')`)[0].c;

// 확인 중에는 실제 EBS에 접속하지 않고, EBS가 답하는 모양을 흉내 낸다. 강좌 화면에는 다른 사이트가 읽어도 된다는 머리말이 있고 막는 화면에는 없다.
export const EBS_ANSWERS = {
  open: { status: 200, contentType: 'text/html', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<p>EBS</p>' },
  shut: { status: 403, contentType: 'text/html', body: '<h1>Forbidden</h1>' },
};
export const pretendEbs = (context, now = { ebs: 'open' }) => context.route('https://primary.ebs.co.kr/**', (r) => (EBS_ANSWERS[now.ebs] ? r.fulfill(EBS_ANSWERS[now.ebs]) : r.abort('internetdisconnected')));

// 문제를 모으는 통. expected 는 일부러 낸 실패 응답의 상태 번호들이다.
// expected 는 어느 주소에서든 괜찮은 응답 번호, gone 은 없다(404)고 답하는 것이 맞는 주소 모양이다.
export function makeLog({ expected = [400, 401], gone = null } = {}) {
  const problems = [];
  const check = (cond, what) => { if (!cond) problems.push('확인 실패: ' + what); console.log(cond ? '  ✓ ' + what : '  ✗ ' + what); };
  // quiet 는 일부러 막거나 끊은 요청의 주소 모양. 그 요청의 실패 글은 문제로 세지 않는다.
  const watch = (page, who, { quiet = null } = {}) => {
    // 화면은 글꼴을 기다리지 않고 뜬다. 구글 글꼴이 늦게 와도 여는 일이 멈추지 않게 문서만 기다린다.
    for (const name of ['goto', 'reload']) {
      const open = page[name].bind(page);
      page[name] = (...args) => (name === 'goto' ? open(args[0], { waitUntil: 'domcontentloaded', ...args[1] }) : open({ waitUntil: 'domcontentloaded', ...args[0] }));
    }
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const status = /Failed to load resource: the server responded with a status of (\d+)/.exec(m.text());
      if (status && expected.includes(Number(status[1]))) return;
      // 지운 뒤 사진이 없어졌는지 일부러 불러 보는 404는 문제로 세지 않는다.
      const url = m.location().url || '';
      if (status && status[1] === '404' && (url.includes('/api/photo/') || (gone && gone.test(url)))) return;
      if (quiet && /CORS policy|net::ERR_/.test(m.text()) && quiet.test(`${m.text()} ${m.location().url || ''}`)) return;
      problems.push(`${who} console: ${m.text()} ${m.location().url || ''}`);
    });
    page.on('pageerror', (e) => problems.push(`${who} pageerror: ${e.message}`));
  };
  const finish = () => {
    console.log(problems.length ? `\n문제 ${problems.length}건:\n- ${problems.join('\n- ')}` : '\n문제 없음');
    process.exit(problems.length ? 1 : 0);
  };
  return { problems, check, watch, finish };
}

// 입력 칸에 커서가 있는 채로 전체 화면을 찍으면, 찍은 뒤 화면 위치가 늦게 되돌아가 다음 누르기가 빗나간다.
export async function shoot(page, name) {
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}
// 아이폰 사파리는 기본 모양의 날짜 칸에 너비 계산(content-box)과 가장 작은 너비를 강제로 넣는다(WebKit RenderThemeIOS).
// 시험용 크로미움에는 이 동작이 없으므로 똑같이 흉내 낸 뒤, 자기 자리(.field) 밖으로 나간 날짜 칸을 세어 돌려준다.
export const spilledDates = (page) => page.evaluate(() => [...document.querySelectorAll('input[type="date"]')].filter((el) => {
  if (getComputedStyle(el).appearance !== 'none') { el.style.boxSizing = 'content-box'; el.style.minWidth = '130px'; }
  const spilled = el.getBoundingClientRect().right > el.closest('.field').getBoundingClientRect().right + 0.5;
  el.style.boxSizing = ''; el.style.minWidth = '';
  return spilled;
}).length);
export const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
