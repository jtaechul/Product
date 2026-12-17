# 야추

보드게임 동호회 연말 이벤트용 주사위 게임 (2026-12-16 ~ 12-31). 1938년 원조 요트(Yacht) 규칙.

- 게임: https://jtaechul.github.io/Product/speed-yacht/
- 순위표 서버: https://speed-yacht.jtaechul.workers.dev/api/top

## 구성

| 파일 | 역할 |
|---|---|
| `index.html` · `style.css` | 화면 뼈대와 보드게임 카페 테마(나무 테이블·종이 점수표) |
| `js/game.js` | 진행(굴리기 → 남기기 → 적기), 이어하기, 순위표, 이름·도움말 창 |
| `js/scoring.js` | 점수 계산 순수 함수. 게임과 서버가 같은 파일을 씀 |
| `js/stage3d.js` | 3D 주사위 판. three.js(그리기) + cannon-es(물리)로 실제로 굴려 윗면을 읽음 |
| `js/stage2d.js` | 3D(WebGL)를 못 쓰는 기기용 예비 2D 판. 주소 뒤에 `?2d` 를 붙이면 강제로 볼 수 있음 |
| `js/audio.js` | 효과음·배경음악. 음원 파일 없이 Web Audio로 합성 |
| `js/fx.js` | 색종이·떠오르는 점수·큰 글자 알림 |
| `js/textures.js` | 나뭇결·천·주사위 면을 코드로 그림(이미지 파일 없음) |
| `vendor/` | three.js r160, cannon-es 0.20 (로컬 보관, 빌드 없음) |
| `tests/scoring.test.mjs` | 칸별 경계값 테스트 — `node --test speed-yacht/tests/scoring.test.mjs` |
| `worker/` | Cloudflare Worker + SQLite Durable Object 순위표 서버 |

## 화면 흐름

- 굴리기·남기기: 주사위 판이 화면을 가득 채운다(위 상태줄·아래 버튼만 남김). 주사위는 아래 버튼 쪽에서 판 안으로 던져진다.
- 적기: '점수 적기'를 누르거나 세 번을 다 굴리면 **반투명 점수표**가 아래에서 올라오고, 주사위 5개는 눈 순서대로 위쪽 줄에 정렬된다. 더 굴릴 수 있으면 '주사위로'를 눌러 판으로 돌아간다.
- 점수표가 내려가 있는 동안에는 안내 줄이 "지금 적는다면 가장 높은 칸"을 알려 준다.

## 규칙

- 12차례. 한 차례에 최대 3번 굴리고, 남길 주사위는 눌러서 위쪽 자리에 둔다. 시간 제한 없음.
- 칸 12개: 1~6(그 눈만 더하기) / 3개+2개(5개 합) / 같은 눈 4개(그 4개 합) / 1-2-3-4-5(30) / 2-3-4-5-6(30) / 자유(5개 합) / 야추(50). 윗줄 보너스 없음. 이론 최대 297점.
- 기록 판은 이름별 **하루 3판**(한국 시간 기준). 시작할 때 1판이 차감되고, 이후 판은 연습 판.
- 기록 판은 끝나면 자동으로 순위표에 올라간다. 서버는 판마다 보낸 주사위 눈·칸 기록으로 **점수를 다시 계산**하고, 12칸을 다 채운 판만 받는다.
- 같은 이름은 최고 점수만 남는다. 동점은 먼저 기록한 사람이 위.
- 하던 판은 폰에 저장되어 나갔다 와도 이어서 할 수 있다(시작 후 3시간이 지나면 순위표 등록 불가).
- 마감: 2027-01-01 00:00 KST (`worker/worker.js`의 `END_AT`).
- `js/scoring.js`의 `RULES_VERSION`을 올리면 서버가 다음 배포 때 순위표와 판 수 기록을 비운다(규칙이 바뀌면 예전 점수와 비교할 수 없으므로).

## 배포

- 게임 화면: `main` 푸시 → GitHub Pages 자동 배포 (`deploy-pages.yml`).
- 서버: `speed-yacht/worker/**` 또는 `js/scoring.js` 변경 푸시 → `deploy-speed-yacht-worker.yml` 이 Cloudflare에 자동 배포 (`CF_API_TOKEN` 시크릿 사용).
- 로컬 테스트: `cd speed-yacht/worker && npx wrangler dev` 후 게임 주소 뒤에 `?api=http://localhost:8787`.
