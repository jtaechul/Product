// 화면 확인을 한 번에 돌린다: 자료 옮기기, 부모 화면, 아이 화면, EBS가 막혔을 때, 세 화면의 전체 흐름을 각자의 로컬 실행기에서 동시에 눌러 본다.
// 실행: allimjang 폴더에서 `npm run e2e` (playwright 와 wrangler 4.20.0 이 필요하다). 문제가 있으면 0이 아닌 값으로 끝난다.
// 로컬 자료(.wrangler/e2e)만 지우고 쓴다. 배포된 자료는 건드리지 않는다. 일부만 돌리려면 ONLY=migrate,live 처럼 넣는다.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { hashPassword } from '../src/auth.js';
import { makeV1 } from './fixtures/schema-v1.mjs';

const { ROOT, PARENT, seed, randomCode } = await import('./helpers/e2e.mjs');
const FIRST_PORT = Number(process.env.E2E_PORT || 8787);
const kidToken = randomUUID();
const running = new Set();
process.on('exit', () => running.forEach((stop) => stop()));

async function waitUntilUp(child, base) {
  for (let i = 0; i < 180; i++) {
    if (child.exitCode !== null) throw new Error('로컬 실행기가 뜨지 못했습니다');
    try { if ((await fetch(`${base}/api/parent/state`)).ok) return; } catch { /* 아직 뜨는 중 */ }
    await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
  throw new Error('로컬 실행기가 90초 안에 뜨지 않았습니다');
}

// 확인마다 자기 실행기와 자기 자료를 쓰므로 한꺼번에 돌려도 서로 섞이지 않는다. 결과 글은 끝난 뒤 한 덩어리로 보여 준다.
async function runOne({ key, label, env = {}, before }, i) {
  const state = `${ROOT}.wrangler/e2e/${key}`;
  const base = `http://localhost:${FIRST_PORT + i}`;
  let out = '';
  let stop = () => {};
  try {
    rmSync(state, { recursive: true, force: true });
    if (before) await before(state);
    const dev = spawn('npx', ['wrangler@4.20.0', 'dev', 'tests/helpers/e2e-worker.mjs', '--port', String(FIRST_PORT + i), '--inspector-port', String(9330 + i), '--persist-to', state], { cwd: ROOT, stdio: 'ignore', detached: true });
    stop = () => { running.delete(stop); try { process.kill(-dev.pid, 'SIGTERM'); } catch { /* 이미 끝났다 */ } };
    running.add(stop);
    await waitUntilUp(dev, base);
    const code = await new Promise((resolve) => {
      const child = spawn(process.execPath, [`tests/e2e-${key}.mjs`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BASE: base, E2E_STATE: state, ...env } });
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { out += d; });
      child.on('exit', resolve);
    });
    return { label, ok: code === 0, out };
  } catch (e) {
    return { label, ok: false, out: `${out}\n중단: ${e.message}` };
  } finally {
    stop();
  }
}

// 옛 구조(한 가정)의 자료를 SQL 글로 받아 로컬 데이터베이스에 넣는다.
async function seedOldHome(state) {
  const out = [];
  const quote = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
  const stmt = (text) => ({ text, bind: (...args) => { let i = 0; return stmt(text.replace(/\?/g, () => quote(args[i++]))); }, run: async () => { out.push(text); } });
  const DB = { prepare: stmt, batch: async (list) => { out.push(...list.map((x) => x.text)); } };
  const sha = (t) => createHash('sha256').update(t).digest('hex');
  await makeV1({ DB }, { kidPw: await hashPassword('pw12'), parentPw: await hashPassword(PARENT.password), kidTokenHash: sha(kidToken), parentTokenHash: sha(randomUUID()), settings: { family_code: randomCode(6) } });
  out.push("UPDATE sessions SET expires_at = '2099-01-01T00:00:00.000Z'"); // 언제 돌려도 로그인이 살아 있게
  seed(state, out);
}

const ALL = [
  { key: 'migrate', label: '자료 옮기기', env: { KID_TOKEN: kidToken }, before: seedOldHome },
  { key: 'parent', label: '부모 화면' },
  { key: 'kid', label: '아이 화면' },
  { key: 'door', label: 'EBS가 막혔을 때' },
  { key: 'quiz', label: '강의 뒤 퀴즈' },
  { key: 'live', label: '세 화면의 전체 흐름' },
];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const results = await Promise.all(ALL.filter((x) => !only || only.includes(x.key)).map(runOne));
for (const r of results) console.log(`\n===== ${r.label} =====\n${r.out.trim()}`);
const failed = results.filter((r) => !r.ok).map((r) => r.label);
console.log(failed.length ? `\n화면 확인 실패: ${failed.join(', ')}` : '\n화면 확인: 모두 문제 없음');
process.exit(failed.length ? 1 : 0);
