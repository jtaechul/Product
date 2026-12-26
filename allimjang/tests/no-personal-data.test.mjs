// 저장소 점검. 이 저장소는 누구나 볼 수 있으므로 allimjang/ 아래 글자 파일에
// 메일 주소, 발송 창구 주소, 가족·설치 코드 값, 비밀 값이 들어 있지 않은지 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SKIP_DIRS = new Set(['.wrangler', 'node_modules', 'shots', '.git']);
const TEXT = /\.(js|mjs|gs|json|toml|md|html|css|txt|yml|yaml|svg)$/;
const SELF = 'tests/no-personal-data.test.mjs';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (TEXT.test(name)) out.push(path);
  }
  return out;
}
const files = walk(ROOT).map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, 'utf8') }));
const scan = (pattern, allowed) => {
  const found = [];
  for (const { path, text } of files) {
    if (path === SELF) continue;
    for (const m of text.matchAll(pattern)) if (!allowed(m[0], path)) found.push(`${path}: ${m[0]}`);
  }
  return found;
};

test('점검할 파일을 충분히 찾는다', () => {
  assert.ok(files.length >= 50, `파일 ${files.length}개`);
  for (const must of ['src/worker.js', 'public/kid.js', 'docs/user-guide.md', 'tools/mail-relay.gs', 'wrangler.toml']) {
    assert.ok(files.some((f) => f.path === must), must);
  }
});

test('메일 주소가 없다(받을 수 없는 시험용 주소만 예외)', () => {
  // 예외: 실제로 받을 수 없는 시험용 도메인(.invalid, example.*, test.local), 안내 문구의 자리 표시.
  const fake = (address) => /@([a-z0-9-]+\.)*(invalid|example|test\.local)$|@example\.(com|org|net)$/i.test(address);
  const found = scan(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g, (hit) => {
    if (fake(hit)) return true;
    return /^[a-z-]+@\d+\.\d+/.test(hit); // 꾸러미 이름@판 번호 (예: wrangler@4.20.0)
  });
  assert.deepEqual(found, []);
});

test('발송 창구의 실제 주소가 없다', () => {
  // 구글 앱스 스크립트의 실제 배포 주소는 /macros/s/ 뒤에 긴 고유 값이 온다. 시험용 짧은 값과 자리 표시만 허용한다.
  const found = scan(/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+/g, (hit) => /\/s\/(TEST|X|…)$/.test(hit) || hit.split('/s/')[1].length < 20);
  assert.deepEqual(found, []);
});

test('가족 코드·설치 코드·열쇠 값이 설정 파일이나 코드에 적혀 있지 않다', () => {
  // 코드 값은 워커가 처음 실행될 때 무작위로 만들어 데이터베이스에만 둔다.
  const assigned = /(family_code|setup_code|relay_key|parent_pw|admin_pw|invite_code|RELAY_KEY|FAMILY_CODE|SETUP_CODE)["']?\s*[:=]\s*["'][A-Za-z0-9]{6,}["']/g;
  assert.deepEqual(scan(assigned, () => false), []);
  const toml = files.find((f) => f.path === 'wrangler.toml').text;
  assert.ok(!/\[vars\]/.test(toml), 'wrangler.toml 에 [vars] 가 없어야 한다');
  assert.ok(!/(token|secret|password|key)\s*=/i.test(toml), 'wrangler.toml 에 비밀 값이 없어야 한다');
});

test('비밀 값처럼 보이는 긴 문자열이 없다', () => {
  // 클라우드플레어·구글·깃허브 열쇠의 흔한 모양과, 40자 이상 16진수(해시·토큰).
  const patterns = [/AIza[0-9A-Za-z_-]{30,}/g, /gh[pousr]_[A-Za-z0-9]{30,}/g, /sk-[A-Za-z0-9_-]{30,}/g, /\b[0-9a-f]{40,}\b/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----/g];
  for (const pattern of patterns) assert.deepEqual(scan(pattern, () => false), [], String(pattern));
});

test('시험 자료의 아이 이름은 정해 둔 가짜 이름만 쓴다', () => {
  // 시험과 확인 스크립트가 가입시키는 이름을 모아 허용 목록과 견준다.
  const allowed = new Set(['가람', '나래', '다솜', '아이', '가람네', '나래네', '다솜네']); // '아이'는 번호를 붙여 쓰는 자리 표시, '…네'는 지어낸 가정 이름
  const names = new Set();
  for (const { path, text } of files) {
    if (!path.startsWith('tests/') || path === SELF) continue;
    // 가입시키는 줄(loginId 가 함께 있는 줄)과 메일 문구의 kidName 만 본다. 화면 단추 이름(name: '가입하기')은 대상이 아니다.
    for (const line of text.split('\n')) {
      if (!/loginId|kidName/.test(line)) continue;
      const clean = line.replace(/getBy\w+\([^)]*\)/g, ''); // 화면 요소를 찾는 부분은 뺀다
      for (const m of clean.matchAll(/(?:name|kidName):\s*'([가-힣]{2,4})\d?'/g)) names.add(m[1]);
    }
  }
  assert.ok(names.size >= 2);
  for (const name of names) assert.ok(allowed.has(name), `시험 자료의 이름: ${name}`);
});

test('사진·그림 파일은 저장소에 넣지 않는다(화면 그림은 git 이 무시)', () => {
  const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  for (const line of ['tests/shots/', '.wrangler/']) assert.ok(ignore.includes(line), `.gitignore: ${line}`);
});
