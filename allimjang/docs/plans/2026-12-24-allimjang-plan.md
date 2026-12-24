# 방학 알림장 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 초등 자녀가 매일 할 과제를 도장으로 끝내고, 부모가 원격으로 현황·인증을 보고 메일 알림을 받는 가족용 웹앱을 만든다.

**Architecture:** 클라우드플레어 워커 하나(`allimjang`)가 정적 화면(`public/`)과 JSON API(`/api/*`)를 함께 제공한다. 기록은 D1, 사진은 KV(7일 만료), 정시 메일은 워커 cron이 맡는다. 과제 배정·연속 도장·커리큘럼 제안·메일 문구는 입출력만 있는 순수 모듈로 분리해 시험을 먼저 쓴다. 하루의 과제는 그날 처음 열릴 때 `day_items` 로 찍어 두고(스냅샷), 문제집 쪽·EBS 회차는 "끝낸 기록"에서 계산한다.

**Tech Stack:** Cloudflare Workers(ES 모듈, 런타임 의존성 0개) · D1 · KV · Workers cron · 빌드 없는 HTML/CSS/JS · 시험은 Node 22 `node:test` + `node:sqlite`(D1 대역) · 브라우저 확인은 `npx wrangler@4.20.0 dev` + Playwright(사전 설치됨) · 메일은 Google Apps Script 발송 창구.

**Spec:** `allimjang/docs/2026-12-24-allimjang-design.md` (화면 기준: `allimjang/docs/mockup-stamp-notebook.html`, 캐릭터 기준: `allimjang/docs/mockup-characters.html` 의 D)

## Global Constraints

- 모든 파일은 `allimjang/` 안에 둔다. 한 커밋은 `allimjang/` 만 고친다. `.github/` 는 별도 커밋. `spotlight/` 등 다른 폴더는 건드리지 않는다.
- 커밋은 경로를 지정한다: `git add -- allimjang && git commit -m "allimjang: <내용>" -- allimjang`. 작업 브랜치는 `claude/vigilant-mayer-om4kkl`.
- 공개 저장소다. 실제 이름·이메일·아이디·가족 코드·설치 코드·발송 창구 주소를 파일에 쓰지 않는다. 시험 자료의 이름은 `가람`, `나래` 를 쓴다.
- OS 이모지 금지. 아이콘은 직접 그린 SVG나 글자만.
- 색: 바탕 `#EAF3F8`, 모눈 `#CFE0EA`, 글자 `#1E2A5A`, 도장 `#D7263D`, 형광펜 `#FFE45C`. 글꼴: 제목 Gaegu 700, 본문 Gowun Dodum.
- 폭 600px(태블릿 세로)와 360px(휴대전화)에서 깨지지 않는다. 누르는 곳은 48px 이상.
- "오늘"과 모든 날짜는 한국 시간(Asia/Seoul) 기준 `YYYY-MM-DD`.
- 런타임 npm 의존성 0개. `wrangler` 는 `4.20.0` 고정. `compatibility_date = "2025-04-01"`.
- 사용자 입력은 화면에 `textContent` 로만 넣는다(`innerHTML` 에 사용자 값 금지). SQL은 `prepare().bind()` 만.
- 길이 제한: 이름 20자, 소감 200자, 과제 이름 60자, 아이디 3~20자 `[a-z0-9_]`. 비밀번호: 아이 4자 이상, 부모 8자 이상(각 72자 이하).
- 오류 응답 형식: `{"error":{"code":"...","message":"한국어 안내"}}`. 내부 정보(스택, SQL)는 내보내지 않는다.
- 1차 범위 밖(만들지 않는다): 잠금 연동, 부모 승인 단계, 푸시 알림, 형제 비교 화면, 보상 누적.

## Review Focus

설계서가 직접 말하지 않지만 실제 사용에서 만나기 쉬운 다섯 가지. 각 줄의 시험은 괄호 안 과제에 들어 있다.

1. **자정을 넘긴 화면**: 어제 열어 둔 화면에서 도장을 누르면 어제 과제가 바뀌면 안 된다. `DAY_CHANGED` 로 답하고 화면은 새로 불러온다. (Task 7)
2. **두 번 누름·두 기기 동시 사용**: 같은 도장 요청이 두 번 와도 결과는 한 번 찍힌 것과 같고 진도가 두 번 넘어가지 않는다. (Task 7)
3. **오늘 과제가 찍힌 뒤 부모가 과제를 고치거나 지움**: 아직 안 한 항목은 새 내용으로 바뀌고, 이미 도장 찍힌 항목은 그대로 남는다. (Task 10)
4. **아이폰 사진(HEIC, 10MB 이상)·사진이 아닌 파일**: 기기에서 줄일 수 없으면 "사진을 다시 골라 주세요"를 보여 주고, 서버는 1.5MB 초과·형식 불일치를 `PHOTO_REJECTED` 로 거절한다. 실패해도 도장은 찍히지 않는다. (Task 8, 9)
5. **과제가 없는 날·방학 기간 미설정·학년 변경**: 과제 0개인 날은 "오늘은 쉬는 날이에요" 화면이고 알리기 단추·메일이 없다. 방학 기간이 비어 있으면 매일을 방학으로 본다. 부모가 학년을 바꾸면 기존 EBS 과제는 멈추고 새 제안을 확인받는다(자동으로 섞지 않는다). (Task 6, 13)

## File Structure

```
allimjang/
├── wrangler.toml            워커 설정(D1 `DB`, KV `PHOTOS`, 정적 자산 `ASSETS`, cron)
├── package.json             {"type":"module","scripts":{"test":"node --test tests/*.test.mjs"}} 의존성 없음
├── src/
│   ├── worker.js            fetch·scheduled 진입점, 경로 나누기, 보호 머리말 적용
│   ├── http.js              응답 도우미, 보호 머리말, Origin 검사, 본문 읽기
│   ├── db.js                표 만들기(ensureSchema), 설정 읽기·쓰기
│   ├── auth.js              비밀번호 해시, 세션, 시도 제한, 접속 기록
│   ├── dates.js             한국 시간 날짜 도우미
│   ├── planner.js           (순수) 날짜별 과제 배정, 진도 계산
│   ├── streak.js            (순수) 연속 도장 계산
│   ├── days.js              하루 스냅샷 만들기·도장·취소·알리기·다시 풀기
│   ├── curriculum.js        (순수) EBS 주간 커리큘럼 제안
│   ├── mailer.js            (순수) 메일 문구 + 발송·중복 방지·하루 한도
│   ├── cron.js              매시 실행: 저녁 요약, 미시작 경고
│   ├── routes/kid.js        아이 API
│   ├── routes/parent.js     부모 API
│   └── data/ebs-catalog.js, ebs-rules.js   수집한 강좌 목록, 추리는 규칙
├── public/
│   ├── index.html, kid.js, kid.css, api.js, sprout.js, shrink.js, robots.txt
│   └── parent/index.html, parent.js, parent.css
├── tools/collect-ebs.mjs, tools/mail-relay.gs
├── tests/helpers/env.mjs, tests/*.test.mjs, tests/fixtures/
└── docs/mail-setup-guide.md, docs/user-guide.md
```

---

## 1단계. 뼈대와 위험 확인

### Task 1: 뼈대, 보호 머리말, 배포 경로

**Files:**
- Create: `allimjang/wrangler.toml`, `allimjang/package.json`, `allimjang/src/worker.js`, `allimjang/src/http.js`, `allimjang/public/index.html`, `allimjang/public/robots.txt`, `allimjang/tests/helpers/env.mjs`, `allimjang/tests/http.test.mjs`
- Create (별도 커밋): `.github/workflows/deploy-allimjang.yml`

**Interfaces:**
- Produces: `json(data, status=200): Response` · `fail(status, code, message): Response` · `secure(response): Response`(보호 머리말을 덧붙인 새 응답) · `sameOrigin(request): boolean` · `clientIp(request): string` · `readJson(request, maxBytes=10000): Promise<object>`(초과·형식 오류 시 `fail(400,'BAD_REQUEST',…)` 을 throw)
- Produces (시험 도우미): `makeEnv(): {DB, PHOTOS, ASSETS}`(DB는 `node:sqlite` 위에 `prepare/bind/first/all/run/batch` 를 흉내 낸 대역, PHOTOS는 `put(key, value, {expirationTtl})/get(key,{type})/delete` 를 가진 Map 대역이며 `expirationTtl` 을 기록) · `call(env, method, path, {body, cookie, headers, now}): Promise<Response>`(기본 `Origin: https://test.local`)

- [ ] **Step 1: 준비물 만들기(실행자가 Cloudflare 도구로)** — D1 데이터베이스 `allimjang`, KV 저장소 `allimjang-photos` 를 만들고 번호를 `wrangler.toml` 에 적는다.

```toml
name = "allimjang"
main = "src/worker.js"
compatibility_date = "2025-04-01"
[assets]
directory = "public"
binding = "ASSETS"
run_worker_first = true
[[d1_databases]]
binding = "DB"
database_name = "allimjang"
database_id = "<만든 번호>"
[[kv_namespaces]]
binding = "PHOTOS"
id = "<만든 번호>"
[triggers]
crons = ["0 * * * *"]
```

- [ ] **Step 2: 실패하는 시험 쓰기** (`tests/http.test.mjs`)

```js
test('모든 응답에 보호 머리말이 붙는다', async () => {
  const r = await call(makeEnv(), 'GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(r.headers.get('Content-Security-Policy'), /default-src 'self'/);
  assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
});
test('다른 사이트에서 온 변경 요청은 거절한다', async () => {
  const r = await call(makeEnv(), 'POST', '/api/kid/logout', { headers: { Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error.code, 'BAD_ORIGIN');
});
test('없는 API와 내부 오류는 내부 정보를 내보내지 않는다', async () => {
  const r = await call(makeEnv(), 'GET', '/api/nope');
  assert.equal(r.status, 404);
  assert.deepEqual(Object.keys((await r.json()).error).sort(), ['code', 'message']);
});
```

- [ ] **Step 3: 실패 확인** — Run: `cd allimjang && node --test tests/*.test.mjs` → FAIL (모듈 없음)
- [ ] **Step 4: 구현** — `http.js` 의 위 함수들과 `worker.js` 의 `export default { fetch, scheduled }`. `/api/*` 가 아니면 `env.ASSETS.fetch(request)`. GET·HEAD가 아닌 `/api/*` 요청은 `sameOrigin` 을 통과해야 한다. 처리 중 예외는 `fail(500,'SERVER_ERROR','잠시 후 다시 해 주세요')`. CSP 값:
  `default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
  그 밖의 머리말: `Permissions-Policy: camera=(self), geolocation=(), microphone=()`, `Cache-Control: no-store`(`/api/*` 만). `robots.txt` 는 `User-agent: *` / `Disallow: /`.
- [ ] **Step 5: 통과 확인** — Run: `node --test tests/*.test.mjs` → PASS
- [ ] **Step 6: 배포 워크플로(별도 커밋)** — `main` 과 `claude/vigilant-mayer-om4kkl` 의 `allimjang/**` 변경 시: checkout → `actions/setup-node@v4`(22) → `node --test tests/*.test.mjs`(`working-directory: allimjang`) → `cloudflare/wrangler-action@v3`(`apiToken: ${{ secrets.CF_API_TOKEN }}`, `workingDirectory: allimjang`, `wranglerVersion: "4.20.0"`). `workflow_dispatch` 포함.
- [ ] **Step 7: 커밋·push 후 실제 배포 확인** — `gh api "repos/jtaechul/product/actions/runs?per_page=5"` 로 `Deploy Allimjang` 이 `success` 인지, `curl -s https://allimjang.jtaechul.workers.dev/api/health` 가 `{"ok":true}` 인지 본다. 권한 오류(D1·KV 묶기 거절)로 실패하면 멈추고 사용자에게 토큰 권한 추가를 단계별로 안내한다(다른 길로 돌아가지 않는다).

### Task 2: 메일 발송 창구(위험 확인)

**Files:**
- Create: `allimjang/tools/mail-relay.gs`, `allimjang/docs/mail-setup-guide.md`, `allimjang/src/mailer.js`(발송 부분만), `allimjang/tests/mailer-send.test.mjs`

**Interfaces:**
- Produces: `deliver(relay: {url, key}, mail: {to: string[], subject: string, text: string}, fetchImpl=fetch): Promise<{ok: boolean, reason?: string}>` — `relay.url` 로 `POST` JSON `{key, to, subject, text}`. 응답 JSON `{ok:true}` 일 때만 성공. `url` 이 `https://script.google.com/` 로 시작하지 않으면 `{ok:false, reason:'BAD_RELAY'}`.

- [ ] **Step 1: 실패하는 시험** — `deliver` 가 ① 위 형식으로 한 번 호출하고 `{ok:true}` 를 돌려준다 ② 응답이 `{ok:false}`·HTTP 500·JSON 아님일 때 `{ok:false}` 를 돌려주고 throw 하지 않는다 ③ `http://` 나 다른 호스트 주소는 호출하지 않는다.
- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인** (`node --test tests/*.test.mjs`)
- [ ] **Step 3: `mail-relay.gs` 작성** — `doPost(e)`: 본문 JSON의 `key` 가 스크립트 속성 `RELAY_KEY` 와 같을 때만 `MailApp.sendEmail(to.join(','), subject, text)`. 받는 사람 10명 초과·제목 200자 초과·본문 20000자 초과는 거절. 항상 `{ok: boolean}` JSON을 돌려준다.
- [ ] **Step 4: `mail-setup-guide.md` 작성** — 터미널 없이 따라 하는 순서: script.google.com 접속 → 새 프로젝트 → 코드 붙여넣기 → 스크립트 속성에 `RELAY_KEY`(안내서가 만들어 쓰라고 하는 긴 무작위 값) 등록 → "웹 앱"으로 배포(실행: 나, 액세스: 모든 사용자) → 나온 주소와 열쇠를 부모 화면 설정에 붙여넣기 → "시험 메일 보내기". 각 단계에 누를 단추 이름과, 권한 경고 화면이 무엇이고 어떻게 넘어가는지 적는다.
- [ ] **Step 5: 커밋** — `allimjang: 메일 발송 창구와 설정 안내서`
- [ ] **Step 6: 사용자에게 안내서 전달** — 실제 발송 확인은 Task 14의 "시험 메일 보내기"에서 한다. 사용자가 설정하는 동안 다음 과제를 계속한다. 발송이 끝내 안 되면 `deliver` 만 다른 수단으로 바꾼다(다른 모듈은 `deliver` 만 부른다).

---

## 2단계. 아이 화면까지

### Task 3: 날짜 도우미와 데이터베이스 표

**Files:**
- Create: `allimjang/src/dates.js`, `allimjang/src/db.js`, `allimjang/tests/dates.test.mjs`, `allimjang/tests/db.test.mjs`

**Interfaces:**
- Produces: `kstDate(now: Date): string` · `kstHour(now: Date): number` · `weekdayOf(date: string): 1..7`(월=1, 일=7) · `addDays(date, n): string` · `koreanDateLabel(date): string`(`'12월 28일 월요일'`)
- Produces: `ensureSchema(env): Promise<void>`(여러 번 불러도 안전, 처음 한 번 `setup_code`·`family_code` 를 무작위로 만들어 둔다) · `getSettings(env): Promise<Record<string,string>>` · `setSetting(env, key, value): Promise<void>`
- 표(이 이름을 이후 과제가 그대로 쓴다):
  - `settings(key PK, value)` — 키: `setup_code`, `parent_pw`, `family_code`, `signup_open`(`'1'|'0'`), `vacation_start`, `vacation_end`, `mail_to`(JSON 배열), `relay_url`, `relay_key`, `mail_done`·`mail_evening`·`mail_notstarted`(`'1'|'0'`, 기본 `'1'`), `evening_hour`(기본 `'19'`), `notstarted_hour`(기본 `'14'`)
  - `kids(id PK, login_id UNIQUE, name, pw, grade NULL, created_at)`
  - `sessions(token_hash PK, role, kid_id NULL, expires_at, created_at)`
  - `auth_events(id PK, at, kind, subject, ip_prefix, device, ok)`
  - `tasks(id PK, kid_id, kind 'plain'|'progress'|'ebs', title, subject, weekdays '1,2,3', proof 'check'|'photo'|'note', unit, base_start, per_day, last_no NULL, course_id NULL, base_set_at, active, sort, created_at)`
  - `skips(id PK, kid_id, task_id NULL, date)` — `task_id` 가 NULL이면 그날 전체 쉼
  - `days(kid_id, date, status 'open'|'reported', reported_at, PRIMARY KEY(kid_id, date))` — 상태는 나중에 `'approved'` 를 끼울 수 있게 글자로 둔다
  - `day_items(id PK, kid_id, date, task_id, kind, title, subject, proof, no_from NULL, no_to NULL, link NULL, sort, done_at NULL, done_by NULL, note NULL, photo_key NULL, photo_until NULL)`
  - `mail_log(id PK, date, kind, kid_id, sent_at, UNIQUE(date, kind, kid_id))`

- [ ] **Step 1: 실패하는 시험**

```js
test('한국 시간으로 날짜가 바뀐다', () => {
  assert.equal(kstDate(new Date('2026-12-27T15:00:00Z')), '2026-12-28'); // 한국 0시
  assert.equal(kstDate(new Date('2026-12-27T14:59:59Z')), '2026-12-27');
  assert.equal(kstHour(new Date('2026-12-28T10:00:00Z')), 19);
  assert.equal(weekdayOf('2026-12-28'), 1);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(koreanDateLabel('2026-12-28'), '12월 28일 월요일');
});
test('표 만들기는 두 번 불러도 같고, 코드 두 개를 한 번만 만든다', async () => {
  const env = makeEnv(); await ensureSchema(env); const a = await getSettings(env);
  await ensureSchema(env); const b = await getSettings(env);
  assert.match(a.family_code, /^[2-9A-HJ-NP-Z]{6}$/);
  assert.match(a.setup_code, /^[2-9A-HJ-NP-Z]{10}$/);
  assert.equal(a.family_code, b.family_code); assert.equal(a.signup_open, '1');
});
```

- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인** — 무작위 값은 `crypto.getRandomValues`. `worker.js` 는 `/api/*` 처리 전에 `ensureSchema` 를 부른다.
- [ ] **Step 3: 커밋** — `allimjang: 날짜 도우미와 데이터베이스 표`

### Task 4: 비밀번호·세션·시도 제한

**Files:**
- Create: `allimjang/src/auth.js`, `allimjang/tests/auth.test.mjs`

**Interfaces:**
- Produces: `hashPassword(pw): Promise<string>`(`pbkdf2$100000$<소금>$<해시>`) · `verifyPassword(pw, stored): Promise<boolean>`(상수 시간 비교)
- Produces: `openSession(env, {role: 'kid'|'parent', kidId?: number}, now: Date): Promise<string>`(`Set-Cookie` 값을 돌려준다. 쿠키 이름 `__Host-kid`/`__Host-parent`, `Path=/; HttpOnly; Secure; SameSite=Lax`, 수명 아이 90일·부모 30일) · `whoIs(env, request, role, now): Promise<{kidId?: number}|null>`(아이 세션은 남은 기간이 60일 아래면 90일로 늘린다) · `closeSessions(env, {role, kidId?}): Promise<void>` · `clearCookie(role): string`
- Produces: `isBlocked(env, {kind, subject, ip}, now): Promise<boolean>`(최근 10분 실패가 같은 `kind+subject` 5회 또는 같은 접속지 20회 이상) · `logAttempt(env, {kind, subject, ip, device, ok}, now): Promise<void>`(`ip_prefix` 는 IPv4 앞 세 마디, IPv6 앞 네 마디만 저장)

- [ ] **Step 1: 실패하는 시험** — ① 같은 비밀번호를 두 번 해시하면 값이 다르고 둘 다 `verifyPassword` 가 참 ② 틀린 비밀번호는 거짓 ③ `openSession` 이 준 쿠키로 `whoIs` 가 `{kidId}` 를 돌려주고, `sessions` 표에 토큰 원문이 없다(`token_hash` 만) ④ 91일 뒤 `whoIs` 는 null ⑤ 아이 쿠키로 `whoIs(…,'parent')` 는 null ⑥ 실패 5회 뒤 `isBlocked` 가 참, 11분 뒤 거짓 ⑦ `closeSessions` 뒤 `whoIs` 는 null.
- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인** — Web Crypto `PBKDF2`/`SHA-256` 만 쓴다(Node 22와 워커 양쪽에서 동작).
- [ ] **Step 3: 커밋** — `allimjang: 비밀번호 해시, 세션, 시도 제한`

### Task 5: 가입·로그인 API

**Files:**
- Create: `allimjang/src/routes/kid.js`, `allimjang/src/routes/parent.js`, `allimjang/tests/accounts.test.mjs`
- Modify: `allimjang/src/worker.js`(경로 연결)

**Interfaces:**
- Consumes: Task 1·3·4의 함수
- Produces (경로): `POST /api/parent/setup {setupCode, password}` · `POST /api/parent/login {password}` · `POST /api/parent/logout` · `GET /api/parent/state → {needsSetup, loggedIn}` · `POST /api/kid/signup {loginId, password, name, familyCode}` · `POST /api/kid/login {loginId, password}` · `POST /api/kid/logout` · `GET /api/kid/me → {name, grade}`(로그인 없으면 401 `LOGIN_REQUIRED`)
- Produces: `handleKid(request, env, url, now): Promise<Response|null>` · `handleParent(request, env, url, now): Promise<Response|null>`(맡지 않는 경로는 null)

- [ ] **Step 1: 실패하는 시험**

```js
test('설치 코드가 맞아야 부모 비밀번호를 정할 수 있고, 한 번만 된다', async () => {
  const env = makeEnv(); await ensureSchema(env); const { setup_code } = await getSettings(env);
  assert.equal((await call(env, 'POST', '/api/parent/setup', { body: { setupCode: 'WRONGCODE1', password: 'parent-pass-1' } })).status, 403);
  assert.equal((await call(env, 'POST', '/api/parent/setup', { body: { setupCode: setup_code, password: 'short' } })).status, 400);
  const ok = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: setup_code, password: 'parent-pass-1' } });
  assert.equal(ok.status, 200); assert.match(ok.headers.get('Set-Cookie'), /^__Host-parent=/);
  assert.equal((await call(env, 'POST', '/api/parent/setup', { body: { setupCode: setup_code, password: 'parent-pass-2' } })).status, 409);
});
test('가족 코드가 맞고 가입 받기가 켜져 있어야 가입된다', async () => { /* 틀린 코드 403 FAMILY_CODE, signup_open='0' 이면 403 SIGNUP_CLOSED, 성공 시 __Host-kid 쿠키와 me={name:'가람', grade:null} */ });
test('같은 아이디(대소문자 무시)는 두 번 가입할 수 없다', async () => { /* 409 ID_TAKEN */ });
test('로그인 실패 안내는 아이디가 없든 비밀번호가 틀리든 같다', async () => { /* 둘 다 401 LOGIN_FAILED, message 동일 */ });
test('5번 틀리면 맞는 비밀번호도 10분 동안 막힌다', async () => { /* 6번째 429 TOO_MANY, now를 11분 뒤로 주면 200 */ });
test('아이 쿠키로 부모 API를 부르면 401이다', async () => {});
```

- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인** — 입력 검증은 Global Constraints의 길이·형식 그대로. 가입·로그인·설치의 성공과 실패를 모두 `logAttempt` 로 남긴다. 설치가 끝나면 `setup_code` 를 지운다.
- [ ] **Step 3: 커밋** — `allimjang: 가입과 로그인 API`

### Task 6: 과제 배정(순수 로직)

**Files:**
- Create: `allimjang/src/planner.js`, `allimjang/tests/planner.test.mjs`

**Interfaces:**
- Produces: `progressOf(task, doneItems: {task_id, no_to, done_at}[]): number` — 그 과제에서 지금까지 끝낸 마지막 번호. `done_at >= task.base_set_at` 인 완료 항목의 `no_to` 최댓값, 없으면 `task.base_start - 1`.
- Produces: `planDay({date, tasks, skips, doneItems, vacation: {start, end}|null}): PlannedItem[]` — `PlannedItem = {task_id, kind, title, subject, proof, no_from, no_to, link, sort}`
- Produces: `isFinished(task, doneItems): boolean`(`last_no` 가 있고 `progressOf >= last_no`)
- 규칙: 방학 기간 밖이면 `[]`(기간이 null이면 매일이 방학). `active` 가 아니거나 요일이 아니거나 건너뛰기(`skips`)에 걸리면 뺀다. `kind='plain'` 은 제목 그대로. `progress`/`ebs` 는 `no_from = progressOf+1`, `no_to = min(no_from + per_day - 1, last_no ?? ∞)`, 끝난 과제는 뺀다. 제목: `progress` 는 `"수학 문제집 12~15쪽"`(한 개면 `"… 15쪽"`), `ebs` 는 `"만점왕 국어 5-2 3강"`. `ebs` 의 `link` 는 `https://primary.ebs.co.kr/course/view?courseId=<course_id>`, `proof` 는 항상 `'note'`.

- [ ] **Step 1: 실패하는 시험**

```js
const math = { id: 1, kind: 'progress', title: '수학 문제집', subject: '수학', weekdays: '1,2,3,4,5', proof: 'photo',
  unit: '쪽', base_start: 12, per_day: 4, last_no: 30, base_set_at: '2026-12-01T00:00:00Z', active: 1, sort: 1 };
test('처음에는 시작 쪽부터 하루 분량만큼 나온다', () => {
  const [it] = planDay({ date: '2026-12-28', tasks: [math], skips: [], doneItems: [], vacation: null });
  assert.equal(it.title, '수학 문제집 12~15쪽'); assert.equal(it.no_from, 12); assert.equal(it.no_to, 15);
});
test('끝내면 다음 쪽, 안 한 날은 같은 쪽이 다시 나온다', () => { /* doneItems에 no_to:15 → 16~19, 없으면 12~15 */ });
test('마지막 쪽에서 범위가 잘리고, 다 끝내면 배정에서 빠진다', () => { /* 진도 27 → "28~30쪽", 진도 30 → [] 그리고 isFinished 참 */ });
test('부모가 현재 쪽을 고치면 그 뒤 기록만 센다', () => { /* base_start 40, base_set_at 이후 완료 없음 → 40~43 */ });
test('요일이 아니거나 건너뛰는 날이면 빠진다', () => { /* 토요일 [], task_id skip, task_id=null skip은 전부 [] */ });
test('방학 기간 밖이면 과제가 없고, 기간이 비어 있으면 매일 배정한다', () => {});
test('EBS 과제는 강 번호와 EBS 주소가 붙고 소감 인증이다', () => { /* title "만점왕 국어 5-2 3강", link 형식, proof 'note' */ });
```

- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인**
- [ ] **Step 3: 커밋** — `allimjang: 과제 배정과 진도 계산`

### Task 7: 하루 기록, 도장, 알리기, 연속 도장

**Files:**
- Create: `allimjang/src/days.js`, `allimjang/src/streak.js`, `allimjang/tests/streak.test.mjs`, `allimjang/tests/days.test.mjs`
- Modify: `allimjang/src/routes/kid.js`

**Interfaces:**
- Consumes: `planDay`, `progressOf`(Task 6), `kstDate`(Task 3)
- Produces: `computeStreak(days: {date, total, done}[], today: string): {count: number, recent: {date, state: 'full'|'partial'|'rest'|'today'}[]}` — `recent` 는 오늘 포함 최근 5일. `count` 는 어제부터 거슬러 올라가며 `total>0 && done===total` 인 날의 연속 수(`total===0` 인 날은 건너뛴다), 오늘이 이미 다 끝났으면 1을 더한다.
- Produces: `openDay(env, kidId, date): Promise<{status, items}>`(없으면 `planDay` 결과를 `day_items` 로 찍는다) · `replanOpenItems(env, kidId, date): Promise<void>`(아직 안 한 항목만 다시 계산해 바꾼다. `status='reported'` 인 날은 건드리지 않는다) · `stamp(env, {itemId, kidId, by: 'kid'|'parent', note?, photoKey?, today}, now)` · `unstamp(env, {itemId, kidId, by, today})` · `reportDay(env, kidId, today, now)` · `reopenDay(env, kidId, date)`
- Produces (경로): `GET /api/kid/today → {date, label, name, grade, status, items[], streak}` · `POST /api/kid/items/:id/done {date, note?}` · `POST /api/kid/items/:id/undo {date}` · `POST /api/kid/report {date}`
- 오류 코드: `DAY_CHANGED`(409, 요청의 `date` 가 서버의 오늘과 다름) · `DAY_LOCKED`(409, 이미 알림) · `NOT_FOUND`(404, 내 항목이 아님) · `PROOF_REQUIRED`(400, 소감·사진이 필요한데 없음) · `NOT_ALL_DONE`(409) · `NO_TASKS`(409, 오늘 과제가 없음)

- [ ] **Step 1: 실패하는 시험(연속 도장)**

```js
test('쉬는 날은 연속을 끊지 않는다', () => {
  const r = computeStreak([{ date: '2026-12-24', total: 3, done: 3 }, { date: '2026-12-25', total: 0, done: 0 },
    { date: '2026-12-26', total: 3, done: 3 }, { date: '2026-12-27', total: 2, done: 2 }, { date: '2026-12-28', total: 3, done: 1 }], '2026-12-28');
  assert.equal(r.count, 3); assert.deepEqual(r.recent.map((d) => d.state), ['full', 'rest', 'full', 'full', 'today']);
});
test('못 채운 날에서 끊기고, 오늘을 다 끝내면 하루가 더해진다', () => {});
```

- [ ] **Step 2: 실패하는 시험(하루 기록)**

```js
test('today를 두 번 불러도 항목은 한 벌이다', async () => {});
test('소감 과제는 글이 있어야 도장이 찍히고 200자를 넘으면 거절한다', async () => {});
test('1~2학년의 소감은 세 문장 중 하나만 받는다', async () => { /* '재미있었어요'|'보통이에요'|'어려웠어요' 외 400 */ });
test('같은 도장 요청이 두 번 와도 진도는 한 번만 넘어간다', async () => { /* 두 번 모두 200, 다음 날 범위가 16~19 */ });
test('알리기 전에는 취소할 수 있고, 알린 뒤에는 도장도 취소도 DAY_LOCKED다', async () => {});
test('남은 과제가 있으면 알릴 수 없다', async () => { /* 409 NOT_ALL_DONE */ });
test('어제 화면에서 온 요청은 DAY_CHANGED이고 어제 기록은 바뀌지 않는다', async () => { /* body.date가 어제 */ });
test('다른 아이의 항목 번호로는 NOT_FOUND다', async () => {});
test('과제가 없는 날은 items가 비고 알리기는 NO_TASKS다', async () => {});
```

- [ ] **Step 3: 실패 확인 → 구현 → 통과 확인** — 도장은 `UPDATE … WHERE id=? AND kid_id=? AND done_at IS NULL` 로 한 번만 반영한다. `reportDay` 는 메일을 직접 보내지 않고 `{reported: true}` 만 돌려준다(메일은 Task 14에서 이 지점에 붙인다).
- [ ] **Step 4: 커밋** — `allimjang: 하루 기록, 도장, 알리기, 연속 도장`

### Task 8: 인증 사진

**Files:**
- Create: `allimjang/tests/photos.test.mjs`
- Modify: `allimjang/src/routes/kid.js`, `allimjang/src/days.js`, `allimjang/src/worker.js`

**Interfaces:**
- Produces (경로): `POST /api/kid/items/:id/photo?date=YYYY-MM-DD`(본문은 사진 바이트 그대로, `Content-Type: image/jpeg|png|webp`) → 저장 후 그 항목에 도장 · `GET /api/photo/:itemId`(그 아이 본인 또는 부모만)
- 규칙: 본문 1,500,000바이트 초과 또는 첫 바이트가 JPEG(`FF D8 FF`)·PNG(`89 50 4E 47`)·WebP(`RIFF….WEBP`)가 아니면 400 `PHOTO_REJECTED`. KV 키는 `p/<무작위 32자>`, `expirationTtl: 604800`, `photo_until` 에 만료 시각을 적는다. 응답 머리말 `Cache-Control: private, no-store`. 만료됐거나 KV에 없으면 410 `PHOTO_EXPIRED`. 도장을 취소하면 KV에서도 지운다.

- [ ] **Step 1: 실패하는 시험** — ① JPEG 바이트를 올리면 도장이 찍히고 KV 대역에 `expirationTtl === 604800` 으로 저장된다 ② 글자 파일·1.5MB 초과는 `PHOTO_REJECTED` 이고 도장이 찍히지 않는다 ③ 본인과 부모는 200, 다른 아이는 404, 로그인 없으면 401 ④ `photo_until` 이 지난 뒤에는 410 ⑤ 취소하면 KV에서 사라진다 ⑥ 사진 인증 과제에 `/done` 을 사진 없이 부르면 `PROOF_REQUIRED`.
- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인**
- [ ] **Step 3: 커밋** — `allimjang: 인증 사진 저장과 열람 권한`

### Task 9: 아이 화면

**Files:**
- Create: `allimjang/public/index.html`(Task 1의 것을 대체), `kid.js`, `kid.css`, `api.js`, `sprout.js`, `shrink.js`, `allimjang/tests/sprout.test.mjs`, `allimjang/tests/e2e-kid.mjs`
- Modify: `allimjang/src/routes/kid.js`(`POST /api/kid/grade {grade}`: 학년이 비어 있을 때만 1~6을 저장, 이미 있으면 409 `GRADE_SET`. 커리큘럼 적용은 Task 13에서 덧붙인다), `allimjang/tests/accounts.test.mjs`(이 경로의 시험 추가)

**Interfaces:**
- Consumes: Task 5·7·8의 경로
- Produces: `api(method, path, body?): Promise<any>`(오류 시 `{code, message}` 를 가진 Error. `DAY_CHANGED` 면 화면을 새로 불러온다) · `sproutStage(done, total): 0..5`(`total===0 → 0`, `done===total → 5`, 그 밖은 `min(4, max(done>0 ? 1 : 0, round(done/total*5)))`) · `sproutSvg({stage, mood: 'sleep'|'work'|'happy', sent: boolean, deco: null|'ribbon'|'butterfly'}): string` · `shrinkImage(file: File): Promise<Blob>`(캔버스로 다시 그려 JPEG, 긴 변 1600px 이하, 품질을 0.8에서 0.1씩 낮추며 300KB 이하가 될 때까지. 읽을 수 없는 파일이면 reject)
- 꾸밈 규칙: 연속 도장 3일 이상 `ribbon`, 7일 이상 `butterfly`.

- [ ] **Step 1: 실패하는 시험(순수 부분)** — `sproutStage(0,5)=0`, `(1,5)=1`, `(4,5)=4`, `(5,5)=5`, `(1,2)=3`, `(1,1)=5`, `(2,8)=1`, `(7,8)=4`, `(0,0)=0`. `sproutSvg` 결과에 `<script`·`on` 속성이 없고 `stage:5` 에는 꽃잎 원 5개가 있다.
- [ ] **Step 2: 실패 확인 → `sprout.js` 구현 → 통과 확인** — 그림은 `mockup-characters.html` 의 D(화분, 싹 5단계, 표정 3종, 종이비행기, 반짝이)를 그대로 옮기고 `ribbon`·`butterfly` 를 더한다. 움직임은 CSS 클래스(`bob`, `blink`, `sway`, `twinkle`, `fly`, `hop`)이고 `prefers-reduced-motion: reduce` 에서 멈춘다.
- [ ] **Step 3: 화면 구현** — `mockup-stamp-notebook.html` 의 배치·색·글꼴 그대로. 화면 다섯 가지: ① 로그인 ② 가입(아이디·비밀번호·이름·가족 코드) ③ 학년 고르기(1~6 큰 단추) ④ 알림장 ⑤ 쉬는 날("오늘은 쉬는 날이에요"). 알림장 동작: 체크 과제는 누르면 바로 도장, 소감 과제는 입력창(1~2학년은 세 단추), 사진 과제는 `<input type="file" accept="image/*" capture="environment">` → `shrinkImage` → 올리기, EBS 과제는 "EBS 열기"(`target="_blank" rel="noopener noreferrer"`, 주소가 `https://primary.ebs.co.kr/` 로 시작할 때만) 뒤 소감. 도장은 서버가 성공을 답한 뒤에만 찍는다. 실패하면 과제 아래에 안내를 보이고 다시 누를 수 있다. 사진을 줄일 수 없으면 "사진을 다시 골라 주세요". 찍힌 도장을 누르면 "도장을 지울까요?" 확인 뒤 취소(알린 뒤에는 누를 수 없음). 모든 사용자 값은 `textContent`.
- [ ] **Step 4: 브라우저 확인(`tests/e2e-kid.mjs`, Playwright)** — `npx wrangler@4.20.0 dev --port 8787` 을 띄우고, 600×960과 360×780에서: 가입 → 학년 → (D1에 직접 넣은 과제 3개: 체크·소감·사진) → 각각 도장 → 캐릭터가 꽃으로 바뀜 → 알리기 → 도장 취소 불가를 자동으로 누르고, 단계마다 화면을 찍어 겹침·잘림이 없는지 눈으로 본다. 콘솔 오류 0개, CSP 위반 0개.
- [ ] **Step 5: 커밋·push·배포 확인** — `allimjang: 아이 화면`. 배포된 주소에서 로그인 화면이 열리는지 `curl` 로 확인한다.

---

## 3단계. 부모 화면

### Task 10: 부모 API

**Files:**
- Create: `allimjang/tests/parent.test.mjs`
- Modify: `allimjang/src/routes/parent.js`, `allimjang/src/days.js`

**Interfaces:**
- Consumes: `openDay`, `replanOpenItems`, `stamp`, `unstamp`, `reopenDay`, `computeStreak`, `isFinished`
- Produces (경로, 모두 부모 로그인 필요):
  - `GET /api/parent/overview?date=` → `{date, kids: [{id, name, grade, status, done, total, streak, items[]}]}`
  - `GET /api/parent/history?kid=&month=YYYY-MM` → `{days: [{date, total, done, status}]}`
  - `GET|POST /api/parent/tasks`, `PUT|DELETE /api/parent/tasks/:id`(삭제는 `active=0`. 응답의 각 과제에 `current`(다음에 나올 번호)와 `finished` 포함)
  - `POST /api/parent/tasks/:id/position {start}`(현재 쪽 고치기: `base_start`·`base_set_at` 갱신)
  - `POST|DELETE /api/parent/skips`
  - `POST /api/parent/items/:id/done|undo`, `POST /api/parent/days/reopen {kid, date}`
  - `GET|PUT /api/parent/settings`(`parent_pw`·`setup_code` 는 응답에 없음, `relay_key` 는 설정 여부만) · `POST /api/parent/family-code/rotate` · `PUT /api/parent/password {current, next}`
  - `PUT /api/parent/kids/:id {name?, grade?}` · `POST /api/parent/kids/:id/password {password}` · `DELETE /api/parent/kids/:id`
  - `GET /api/parent/auth-events` → 최근 50건

- [ ] **Step 1: 실패하는 시험**

```js
test('부모가 지난 날 도장을 찍으면 오늘의 문제집 범위가 다음 쪽으로 바뀐다', async () => { /* 어제 12~15 미완료, 오늘 12~15 → 부모가 어제 것 완료 → 오늘 16~19 */ });
test('오늘 이미 도장 찍힌 항목은 과제를 고치거나 지워도 그대로 남는다', async () => { /* 안 한 항목만 새 제목, 지운 과제의 안 한 항목은 사라짐 */ });
test('잠긴 날을 다시 풀면 아이가 다시 취소할 수 있다', async () => {});
test('아이 비밀번호를 다시 정하면 그 아이의 기존 로그인이 풀린다', async () => {});
test('아이 계정을 지우면 기록·사진(KV)·세션이 함께 지워진다', async () => {});
test('가족 코드를 바꾸면 옛 코드로는 가입할 수 없다', async () => {});
test('설정 응답에 비밀번호 해시와 발송 창구 열쇠가 없다', async () => {});
test('부모 비밀번호를 바꾸려면 현재 비밀번호가 맞아야 하고, 바꾸면 다른 부모 로그인이 풀린다', async () => {});
test('과제 입력 검증: 이름 60자 초과, 없는 요일, 하루 분량 0은 400이다', async () => {});
```

- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인** — 기록·과제·건너뛰기를 바꾼 뒤에는 그 아이의 오늘에 `replanOpenItems` 를 부른다.
- [ ] **Step 3: 커밋** — `allimjang: 부모 API`

### Task 11: 부모 화면

**Files:**
- Create: `allimjang/public/parent/index.html`, `parent.js`, `parent.css`, `allimjang/tests/e2e-parent.mjs`

**Interfaces:**
- Consumes: Task 5·10의 경로, `public/api.js`, `public/sprout.js`

- [ ] **Step 1: 화면 구현** — 아이 화면과 같은 색·글꼴, 흰 종이 카드 위주로 차분하게. 아래쪽 고정 탭 다섯 개: **오늘**(아이별 카드: 진행 개수, 과제별 완료 시각·소감·사진 작은 그림(누르면 크게), 도장 대신 찍기·지우기, 잠긴 날 풀기) · **기록**(아이 고르기, 달 달력에 다 함·일부·쉼 표시, 날짜를 누르면 그날 내용) · **과제**(아이별 목록, 추가·수정 양식: 종류 일반/진도, 이름, 과목, 요일, 인증 방식, 진도 과제는 시작 번호·하루 분량·마지막 번호·단위, "현재 쪽 고치기", "다 풀었음" 표시, 날짜 하루 쉬기) · **EBS**(Task 13에서 채움, 지금은 자리만) · **설정**(방학 기간, 메일 주소, 알림 켜기·시각, 발송 창구 주소·열쇠, 시험 메일(Task 14에서 연결), 가족 코드와 "가입 받기" 스위치, 아이 계정 관리, 부모 비밀번호 변경, 최근 접속 기록). 첫 방문이면 설치 코드와 새 비밀번호를 받는 화면. 지워진 사진 자리는 "보관 기간이 지나 지워졌어요". 아이가 둘 다 가입했고 가입 받기가 켜져 있으면 "가입이 끝났으면 꺼 주세요" 안내.
- [ ] **Step 2: 브라우저 확인(`tests/e2e-parent.mjs`)** — 390×844(아이폰)와 820×1180에서: 설치 → 과제 추가(일반 1, 진도 1) → 아이로 가입·도장(Task 9 흐름 재사용) → 부모 "오늘"에 반영 → 지난 날 도장 대신 찍기 → 잠긴 날 풀기 → 아이 비밀번호 다시 정하기. 화면을 찍어 겹침·잘림을 본다. 콘솔 오류·CSP 위반 0개.
- [ ] **Step 3: 커밋·push·배포 확인** — `allimjang: 부모 화면`

---

## 4단계. EBS 커리큘럼

### Task 12: 강좌 목록 수집 도구

**Files:**
- Create: `allimjang/tools/collect-ebs.mjs`, `allimjang/src/data/ebs-catalog.js`, `allimjang/src/data/ebs-rules.js`, `allimjang/tests/collect-ebs.test.mjs`, `allimjang/tests/fixtures/ebs-list-g5.html`

**Interfaces:**
- Produces: `parseCourseList(html: string, grade: number): Course[]` — `Course = {courseId: string, title: string, subject: string, grade: number, semester: 1|2|null, lectures: number, series: string}`
- Produces: `classifySubject(title: string, rules): string`(국어·수학·사회·과학·영어·방학생활·기타) · `ebs-catalog.js` 의 `export default Course[]`(1~6학년) · `ebs-rules.js` 의 `export default {subjectKeywords, prefer: {low: string[], high: string[]}, exclude: string[]}`

- [ ] **Step 1: 화면 구조 확인** — `curl -s 'https://primary.ebs.co.kr/course/grade/list?tab=5s&clsfsSysId=21000013&menuClsfnId=25000023'` 로 5학년 목록을 받아 `tests/fixtures/ebs-list-g5.html` 로 저장하고, 강좌 번호·이름·강의 수가 들어 있는 자리와 쪽 넘김 방식, 나머지 학년의 주소 인자(1학년은 `tab=1s&clsfsSysId=21000009&menuClsfnId=25000343&menuPClsfnId=25000018`)를 확인한다. 목록에 강의 수나 과목이 없으면 강좌 화면(`/course/view?courseId=`)에서 읽는다.
- [ ] **Step 2: 실패하는 시험** — 저장한 5학년 화면에서 `parseCourseList` 가 ① 강좌 `100007264`("만점왕 국어 5-2", 강의 수 50, 과목 국어, 2학기)를 찾고 ② 모든 강좌의 `courseId` 가 숫자 글자, `lectures >= 1` 이다. `classifySubject('만점왕 수학 5-2') === '수학'`.
- [ ] **Step 3: 실패 확인 → 구현 → 통과 확인** — 수집은 요청 사이 1초 쉬고, 로그인이 필요한 화면은 부르지 않는다. 사용자 정보는 어떤 요청에도 넣지 않는다.
- [ ] **Step 4: 수집 실행** — `node tools/collect-ebs.mjs > src/data/ebs-catalog.js`. 학년별 강좌 수를 출력해 1학년 141개·5학년 225개 안팎인지 본다. 과목별 개수를 보고 `ebs-rules.js` 의 낱말을 다듬는다(국어·수학·사회·과학·영어·방학생활마다 학년별 1개 이상이 나와야 한다. 안 나오는 학년·과목은 설계서 11장에 "확인하지 못한 것"으로 적는다).
- [ ] **Step 5: 커밋** — `allimjang: EBS 강좌 목록 수집 도구와 자료`

### Task 13: 커리큘럼 제안과 적용

**Files:**
- Create: `allimjang/src/curriculum.js`, `allimjang/tests/curriculum.test.mjs`
- Modify: `allimjang/src/routes/kid.js`, `allimjang/src/routes/parent.js`, `allimjang/public/parent/parent.js`, `allimjang/public/kid.js`

**Interfaces:**
- Consumes: `ebs-catalog.js`, `ebs-rules.js`, Task 10의 과제 표
- Produces: `targetTerm(grade, direction: 'review'|'preview', month: number): {grade, semester}` — 12~2월: 복습은 그 학년 2학기, 예습은 다음 학년 1학기(6학년은 복습으로 대체). 7~8월: 복습 1학기, 예습 2학기. 그 밖의 달은 12~2월 규칙.
- Produces: `proposeCurriculum({grade, direction, month, weekdays: number[], catalog, rules}): {courses: Course[], slots: {weekday, courseId, subject}[]}` — 3~6학년: 국어 2·수학 2·사회 1·과학 1·영어 1. 1~2학년: 국어 2·수학 2·방학생활 1. 하루 1~2개, 같은 날 같은 과목 없음, 같은 과목의 두 번은 서로 다른 요일. 강좌는 `targetTerm` 에 맞고 `rules.prefer` 순서가 앞선 것.
- Produces: `applyCurriculum(env, kidId, proposal, now): Promise<void>` — 그 아이의 기존 `kind='ebs'` 과제를 `active=0` 으로 하고, 강좌마다 `ebs` 과제 하나(`weekdays` 는 그 강좌의 요일들, `per_day=1`, `base_start=1`, `last_no=lectures`, `unit='강'`)를 만든다.
- Produces (경로): `POST /api/kid/grade {grade}`(학년이 비어 있을 때만. 저장 후 복습 방향·월~금으로 제안을 만들어 바로 적용) · `GET /api/parent/curriculum?kid=&direction=&weekdays=` → `{current, proposal}` · `POST /api/parent/curriculum/apply {kid, slots}` · `GET /api/parent/catalog?grade=&subject=`

- [ ] **Step 1: 실패하는 시험**

```js
test('5학년 겨울 복습 제안은 국어·수학 2번, 사회·과학·영어 1번이다', () => {
  const p = proposeCurriculum({ grade: 5, direction: 'review', month: 12, weekdays: [1, 2, 3, 4, 5], catalog, rules });
  const n = (s) => p.slots.filter((x) => x.subject === s).length;
  assert.deepEqual([n('국어'), n('수학'), n('사회'), n('과학'), n('영어')], [2, 2, 1, 1, 1]);
  for (const d of [1, 2, 3, 4, 5]) { const day = p.slots.filter((x) => x.weekday === d);
    assert.ok(day.length >= 1 && day.length <= 2); assert.equal(new Set(day.map((x) => x.subject)).size, day.length); }
  assert.ok(p.courses.every((c) => c.grade === 5 && c.semester !== 1));
});
test('1학년 제안은 국어 2, 수학 2, 방학생활 1이고 영어는 없다', () => {});
test('6학년 예습은 복습으로 바뀐다 / 요일을 3개만 주면 하루 2개를 넘지 않게 줄여서 제안한다', () => {});
test('1~6학년 모두 제안이 비지 않는다', () => {});
test('학년을 넣으면 EBS 과제가 만들어지고 다음 배정일에 1강이 나온다', async () => {});
test('학년은 아이가 한 번만 넣을 수 있다', async () => { /* 두 번째 409 GRADE_SET */ });
test('부모가 학년을 바꾸면 기존 EBS 과제가 멈추고, 새 제안은 적용을 눌러야 들어간다', async () => {});
test('적용할 강좌 번호가 목록에 없으면 거절한다', async () => { /* 400 */ });
```

- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인**
- [ ] **Step 3: 부모 화면 "EBS" 탭 채우기** — 아이별 현재 강좌(요일, 진행 `3/50강`, 완강 표시), 방향·요일을 바꿔 "다시 제안 받기", 강좌 바꾸기·추가하기(과목별 목록에서 고르기. 1~2학년의 영어, 그 밖의 과목은 여기서 추가), 요일 옮기기, "적용". 아이 화면의 학년 고르기가 끝나면 바로 알림장으로 간다.
- [ ] **Step 4: 브라우저 확인** — 아이 가입 → 5학년 선택 → 알림장에 EBS 과제가 보임 → "EBS 열기"가 새 창으로 EBS 강좌 화면을 연다 → 소감으로 도장 → 부모 EBS 탭에 `1/50강`.
- [ ] **Step 5: 커밋·push·배포 확인** — `allimjang: EBS 커리큘럼 제안과 자동 배정`

---

## 5단계. 메일과 마무리

### Task 14: 메일 문구, 보내는 조건, 정시 실행

**Files:**
- Create: `allimjang/src/cron.js`, `allimjang/tests/mailer.test.mjs`, `allimjang/tests/cron.test.mjs`
- Modify: `allimjang/src/mailer.js`, `allimjang/src/routes/kid.js`, `allimjang/src/routes/parent.js`, `allimjang/src/worker.js`, `allimjang/public/parent/parent.js`

**Interfaces:**
- Consumes: `deliver`(Task 2), `openDay`, `computeStreak`
- Produces: `composeDone({kidName, label, items: {title, note}[], parentUrl})` · `composeEvening({label, kids: {name, done, total, missing: string[], streak}[], parentUrl})` · `composeNotStarted({label, names: string[], parentUrl})` · `composeCurriculum({kidName, grade, courses: string[], parentUrl})` — 모두 `{subject, text}`(일반 글자, 사진·비밀번호 없음)
- Produces: `sendOnce(env, {date, kind: 'done'|'evening'|'notstarted'|'curriculum'|'test', kidId: number}, mail, now, fetchImpl?): Promise<{sent: boolean, reason?: string}>` — 받는 주소·발송 창구가 없으면 `NO_SETUP`, 그 메일이 꺼져 있으면 `OFF`, 같은 `(date, kind, kidId)` 를 이미 보냈으면 `DUP`, 그날 보낸 수가 30이면 `LIMIT`. `test` 는 중복 검사를 하지 않는다.
- Produces: `runHourly(env, now, fetchImpl?): Promise<void>` · 경로 `POST /api/parent/mail/test`

- [ ] **Step 1: 실패하는 시험**

```js
test('완료 메일에는 과제 이름과 소감, 부모 화면 주소가 있고 사진 주소는 없다', () => {});
test('알리기를 누르면 완료 메일이 한 번 가고, 다시 풀었다가 또 알려도 그날은 다시 가지 않는다', async () => {});
test('19시에만 저녁 요약이 가고, 과제가 없는 아이는 요약에서 빠지며, 모두 없으면 보내지 않는다', async () => {});
test('14시에 도장이 하나도 없는 아이가 있으면 경고가 가고, 하나라도 찍었으면 가지 않는다', async () => {});
test('방학 기간 밖에는 어떤 정시 메일도 가지 않는다', async () => {});
test('설정에서 끈 메일은 가지 않는다 / 시각을 20으로 바꾸면 20시에 간다', async () => {});
test('발송 창구가 실패해도 알리기는 성공하고, 실패한 메일은 mail_log에 남지 않는다', async () => {});
test('하루 30통을 넘기면 보내지 않는다', async () => {});
test('학년을 넣으면 커리큘럼 안내 메일이 한 번 간다', async () => {});
```

- [ ] **Step 2: 실패 확인 → 구현 → 통과 확인** — `runHourly` 는 모든 아이의 오늘에 `openDay` 를 먼저 불러 아이가 앱을 안 연 날도 기록에 남게 한다. 완료 메일은 응답을 늦추지 않도록 `ctx.waitUntil` 로 보낸다. `parentUrl` 은 요청의 출처 + `/parent/`.
- [ ] **Step 3: 부모 설정의 "시험 메일 보내기" 연결 후 실제 발송 확인** — 사용자가 `mail-setup-guide.md` 대로 설정을 마쳤으면 배포된 앱에서 시험 메일을 보내고 받은편지함 도착을 사용자에게 확인받는다. 도착하지 않으면 설계서 8.2대로 `deliver` 를 다른 수단으로 바꾸는 방안을 사용자에게 제시한다.
- [ ] **Step 4: 커밋·push·배포 확인** — `allimjang: 메일 알림과 정시 실행`

### Task 15: 보안 점검, 사용 안내, 인계

**Files:**
- Create: `allimjang/tests/security.test.mjs`, `allimjang/tests/no-personal-data.test.mjs`, `allimjang/docs/user-guide.md`
- Modify (별도 커밋): `.github/workflows/deploy-allimjang.yml`(작업 브랜치를 배포 조건에서 뺀다)

- [ ] **Step 1: 실패하는 시험(권한 전수 점검)** — `routes/kid.js`·`routes/parent.js` 가 맡는 모든 경로를 표로 적고, 각 경로에 대해 ① 로그인 없이 401 ② 아이 쿠키로 부모 경로 401 ③ 다른 아이의 `itemId`·`kid` 로 404 ④ GET이 아닌 요청에 다른 `Origin` 이면 403 을 한 번에 돌린다. 소감에 `<img src=x onerror=alert(1)>` 를 넣어도 API가 글자 그대로 돌려주고, `public/*.js` 에 `innerHTML` 로 응답 값을 넣는 곳이 없음을 정규식으로 확인한다(`sprout.js` 의 고정 SVG는 제외).
- [ ] **Step 2: 실패하는 시험(저장소 점검)** — `allimjang/` 아래 모든 글자 파일에 이메일 주소 모양(`@` 뒤 도메인), `script.google.com/macros/s/` 주소, 6·10자리 코드 설정값이 없음을 확인한다(이 시험 파일 자신과 안내서의 예시 문구는 예외 목록으로 둔다).
- [ ] **Step 3: 통과할 때까지 고치기** — Run: `node --test tests/*.test.mjs` → 전체 PASS
- [ ] **Step 4: `user-guide.md` 작성** — 부모용: 처음 설정 순서(설치 코드 → 비밀번호 → 방학 기간 → 메일 → 과제), 아이 가입시키기(가족 코드), 가입 뒤 "가입 받기" 끄기, 아이 기기 홈 화면에 바로가기 만들기(안드로이드·아이폰 각각 단계별), EBS 미리 로그인, 비밀번호를 잊었을 때, 클라우드플레어·구글 계정 2단계 인증 권장. 아이용 한 쪽: 도장 찍는 법.
- [ ] **Step 5: 전체 흐름 브라우저 확인** — 배포된 주소에서 Task 9·11·13의 흐름을 시험용 계정으로 끝까지 돌린 뒤, 시험용 아이 계정을 부모 화면에서 지운다.
- [ ] **Step 6: 커밋, main 머지(저장소 규칙의 자동 배포 절차), 배포 확인**
- [ ] **Step 7: 인계** — Cloudflare 도구로 D1의 `setup_code` 를 읽어 사용자에게 대화로만 전달한다(파일·커밋에 쓰지 않는다). 앱 주소, 부모 화면 주소, 사용 안내 문서를 클릭 가능한 링크로 알린다.
