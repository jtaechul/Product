// 화면 확인을 한 번에 돌린다: 로컬 실행기를 빈 자료로 띄우고, 부모 화면 → 아이 화면 → 전체 흐름 순으로 눌러 본다.
// 실행: allimjang 폴더에서 `npm run e2e` (playwright 와 wrangler 4.20.0 이 필요하다). 문제가 있으면 0이 아닌 값으로 끝난다.
// 로컬 자료(.wrangler/state)만 지우고 쓴다. 배포된 자료는 건드리지 않는다.
import { spawn, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = process.env.E2E_PORT || '8787';
const BASE = `http://localhost:${PORT}`;
// 로컬 확인용 자료에만 넣는 설치 코드. 실행할 때마다 새로 만든다(코드를 파일에 적어 두지 않는다).
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const localSetupCode = [...randomBytes(10)].map((b) => ALPHABET[b & 31]).join('');

const sql = (command) => execFileSync('npx', ['wrangler@4.20.0', 'd1', 'execute', 'allimjang', '--local', '--json', '--command', command],
  { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

async function waitUntilUp(child) {
  for (let i = 0; i < 90; i++) {
    if (child.exitCode !== null) throw new Error('로컬 실행기가 뜨지 못했습니다');
    try { if ((await fetch(`${BASE}/api/parent/state`)).ok) return; } catch { /* 아직 뜨는 중 */ }
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
  throw new Error('로컬 실행기가 90초 안에 뜨지 않았습니다');
}

function runScript(name, env = {}) {
  return new Promise((resolve) => {
    console.log(`\n===== ${name} =====`);
    const child = spawn(process.execPath, [`tests/${name}`], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, BASE, ...env } });
    child.on('exit', (code) => resolve(code === 0));
  });
}

// 부모 비밀번호를 지우고 설치 코드를 다시 넣어, 처음 설정부터 다시 할 수 있게 한다.
function resetToFirstRun() {
  for (const table of ['day_items', 'days', 'tasks', 'skips', 'sessions', 'mail_log', 'kids', 'auth_events']) sql(`DELETE FROM ${table}`);
  sql("DELETE FROM settings WHERE key IN ('parent_pw', 'setup_code')");
  sql(`INSERT INTO settings (key, value) VALUES ('setup_code', '${localSetupCode}')`);
  sql("UPDATE settings SET value = '1' WHERE key = 'signup_open'");
}

rmSync(new URL('../.wrangler/state', import.meta.url), { recursive: true, force: true });
const dev = spawn('npx', ['wrangler@4.20.0', 'dev', '--port', PORT], { cwd: ROOT, stdio: 'ignore', detached: true });
const stopDev = () => { try { process.kill(-dev.pid, 'SIGTERM'); } catch { /* 이미 끝났다 */ } };
process.on('exit', stopDev);

const failed = [];
try {
  await waitUntilUp(dev);
  if (!(await runScript('e2e-parent.mjs'))) failed.push('부모 화면');
  if (!(await runScript('e2e-kid.mjs'))) failed.push('아이 화면');
  resetToFirstRun();
  if (!(await runScript('e2e-live.mjs', { SETUP_CODE: localSetupCode }))) failed.push('전체 흐름');
} catch (e) {
  failed.push(e.message);
} finally {
  stopDev();
}
console.log(failed.length ? `\n화면 확인 실패: ${failed.join(', ')}` : '\n화면 확인: 모두 문제 없음');
process.exit(failed.length ? 1 : 0);
