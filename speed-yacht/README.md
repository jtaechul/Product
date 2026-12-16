# 스피디 야추

보드게임 동호회 연말 이벤트용 30초 주사위 게임 (2026-12-16 ~ 12-31).

- 게임: https://jtaechul.github.io/Product/speed-yacht/
- 순위표 서버: https://speed-yacht.jtaechul.workers.dev/api/top

## 구성

| 파일 | 역할 |
|---|---|
| `index.html` · `style.css` · `js/game.js` | 게임 화면 (바닐라 JS, 외부 라이브러리 없음) |
| `js/scoring.js` | 점수 계산 순수 함수. 게임과 서버가 같은 파일을 씀 |
| `tests/scoring.test.mjs` | 칸별 경계값 테스트 — `node --test speed-yacht/tests/scoring.test.mjs` |
| `worker/` | Cloudflare Worker + SQLite Durable Object 순위표 서버 |

## 규칙 (기획서 v3 대비 변경점)

- 기록 판은 이름별 **하루 3판**(한국 시간 기준). 시작할 때 1판이 차감되고, 이후 판은 연습 판(등록 불가).
- 서버는 점수를 그대로 믿지 않고, 판마다 보낸 주사위 눈·칸 기록으로 **점수를 다시 계산**한다. 이론 최대 345점.
- 같은 이름은 최고 점수만 남는다. 동점은 먼저 기록한 사람이 위.
- 마감: 2027-01-01 00:00 KST (`worker/worker.js`의 `END_AT`). 마감 후에는 순위표가 고정된다.
- 백그라운드로 나가면 타이머가 멈추고 주사위가 가려진다. 탭하면 이어서 진행.
- 디자인: 애플 HIG(Human Interface Guidelines) 기반. 무채색 그룹 배경 + 시스템 블루 강조, SF Pro/Pretendard 글꼴, 애플 워치식 원형 타이머, 라이트/다크 모드 자동 대응. 동양식 주사위(1·4 빨간 눈).
- 칸 이름은 포커 용어 대신 설명형: 자유 / 같은 눈 4 / 3+2 / 4연속 / 5연속 / 야추.

## 배포

- 게임 화면: `main` 푸시 → GitHub Pages 자동 배포 (`deploy-pages.yml`).
- 서버: `speed-yacht/worker/**` 또는 `js/scoring.js` 변경 푸시 → `deploy-speed-yacht-worker.yml` 이 Cloudflare에 자동 배포 (`CF_API_TOKEN` 시크릿 사용).
- 로컬 테스트: `cd speed-yacht/worker && npx wrangler dev` 후 게임 주소 뒤에 `?api=http://localhost:8787`.
