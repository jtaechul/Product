// 야추 순위표 서버 (Cloudflare Worker + SQLite Durable Object)
//  GET  /api/top             상위 30명
//  GET  /api/quota?name=     오늘 남은 기록 판 수
//  POST /api/start  {name}   기록 판 시작 → 1회용 표(token) 발급
//  모든 주소에 ?board=event 를 붙이면 행사 전용 순위표(하루 3판·12-31 마감), 없으면 기본 순위표(횟수 제한·마감 없음)
//  POST /api/roll   {token, name, cells, n, keep}  서버가 주사위를 굴려 눈을 돌려준다(눈은 서버만 정한다)
//  POST /api/submit {token, name, cells}  서버가 자기가 굴린 주사위로 점수를 계산해 저장(이름별 최고 점수만)
//  GET  /api/audit?key=      운영자 확인용 판 기록(열쇠가 맞을 때만). 올라온 판마다 주사위·걸린 시간·기기 정보를 남긴다
import { DurableObject } from 'cloudflare:workers';
import { scoreMoves, MAX_SCORE, RULES_VERSION, CATEGORIES } from '../js/scoring.js';

const DATA_EPOCH = 2; // 이 숫자를 올려 배포하면 순위표·오늘 쓴 판 수를 한 번 비운다(시험 기록 지우기)
const END_AT = Date.parse('2027-01-01T00:00:00+09:00'); // 12-31 24:00 KST 마감
const TICKET_TTL = 3 * 60 * 60 * 1000; // 시간 제한 없는 판이라 넉넉히 3시간
const TOP_N = 30;
// 순위표마다 다른 규칙. limit 0 = 하루 횟수 제한 없음(모든 판이 기록됨), endAt 0 = 마감 없음
const BOARDS = {
  main: { limit: 0, endAt: 0 },        // 기본 주소
  event: { limit: 3, endAt: END_AT },  // 행사 전용 주소(상품)
};
const rule = which => BOARDS[which] ?? BOARDS.main;

// 운영자 확인용 판 기록. 순위표 화면에는 쓰지 않고, 이상한 기록을 나중에 가려내는 근거로만 쓴다.
const AUDIT_KEEP = 4000; // 최근 판만 남긴다
// 열쇠 자체는 코드에 두지 않는다(저장소가 공개라서). 열쇠를 SHA-256으로 바꾼 값만 둔다.
const AUDIT_KEY_HASH = '7007cc9b031f4b3c689bf30f38befe10b29d07ccc29c8103c4c3ccc990dca2a2';
// 자동 가동(사람이 아닌 프로그램·AI가 밤새 돌리는 것) 패턴: 실제로 잡힌 사례를 기준으로 정했다.
//  사례: 한 이름이 10시간 동안 59판을 쉬지 않고 시작(사람은 길어야 서너 시간, 하루 스무 판 남짓).
//  규칙: 최근 8시간 가운데 7개 시간대 이상에서 모두 30판 이상을 시작하면 그 이름의 기록을 12시간 멈춘다(되풀이하면 72시간).
//  기본 순위표의 판 시작 기록으로 판단하고, 멈춤은 기본·행사 순위표 모두에 적용한다.
const PACE = { windowH: 8, hours: 7, starts: 30, holdH: 12, repeatH: 72 };
const HOUR = 3600 * 1000;
export const isAutoPace = ({ n, hrs }) => n >= PACE.starts && hrs >= PACE.hours;

// 쉬운 문턱 세 가지(2026-12-20). 코드를 읽는 사람은 넘을 수 있지만, 넘은 흔적은 audit 에 남는다.
//  1) 판을 시작한 지 1분 안에 올라온 기록은 받지 않는다(사람은 12칸에 빨라도 2분쯤 걸린다)
//  2) 게임 화면이 아닌 곳에서 온 요청은 받지 않는다
//  3) 브라우저가 아닌 프로그램·자동 조종 브라우저의 요청은 받지 않는다
const MIN_GAME_MS = 60 * 1000;
const okOrigin = (origin, env) => origin === 'https://jtaechul.github.io' ||
  (env.DEV_TEST === '1' && /^http:\/\/(localhost|127\.0\.0\.1):8000$/.test(origin)); // 로컬 시험에서만 localhost 허용
const AUTO_UA = /Headless|Playwright|Puppeteer|Selenium|PhantomJS/i;
export function blockReason(meta, env) {
  if (!okOrigin(meta.origin, env)) return 'not_from_site';
  if (!/Mozilla\/5\.0/.test(meta.ua)) return 'not_browser';
  if (AUTO_UA.test(meta.ua)) return 'auto_browser';
  return null;
}

// 4) 기록 판은 휴대폰(태블릿 포함)에서 손으로 할 때만. PC 브라우저, 자동 조종 표시가 켜진 브라우저,
//    휴대폰인 척하는 PC 브라우저, 마우스로만 조작한 판은 받지 않는다. (사례: AI가 윈도우 PC 크롬을 조종)
//    게임 화면이 보내는 기기 정보(sig)를 믿고 판단하므로, 화면을 고쳐 거짓 정보를 보내면 넘을 수 있다.
export function cleanSig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = v => Math.min(Math.max(Number(v) || 0, 0), 99999);
  return { wd: raw.wd ? 1 : 0, pf: String(raw.pf ?? '').slice(0, 20), tp: num(raw.tp), co: raw.co ? 1 : 0, t: num(raw.t), m: num(raw.m) };
}
export function deviceReason(ua, sig, atSubmit) {
  const ios = /iPhone|iPad|iPod/.test(ua), android = /Android/.test(ua);
  if (!sig) return atSubmit ? (ios || android ? null : 'pc') : 'old_page'; // 옛 화면: 하던 판은 받아 주고, 새 판은 새로 고침 뒤에
  if (sig.wd) return 'webdriver';
  if (ios) { if (!/^(iPhone|iPad|iPod)/.test(sig.pf)) return 'emulated'; }
  else if (android) { if (/^(Win|Mac)/.test(sig.pf) || /x86_64|i686/.test(sig.pf)) return 'emulated'; }
  else if (/Macintosh/.test(ua) && sig.pf === 'MacIntel' && sig.tp >= 2 && sig.co) { /* 아이패드·아이폰의 '데스크톱 웹사이트' 표시 */ }
  else return 'pc';
  if (!sig.tp) return 'emulated';                         // 휴대폰이라면서 터치 화면이 없다
  if (atSubmit && sig.m > 0 && !sig.t) return 'mouse_only'; // 한 판을 마우스로만 조작
  return null;
}

const SITE_ORIGINS = ['https://jtaechul.github.io', 'http://localhost:8000', 'http://127.0.0.1:8000'];

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function okKey(k) {
  if (typeof k !== 'string' || k.length < 20 || k.length > 100) return false;
  return (await sha256(k)) === AUDIT_KEY_HASH;
}

// 사람이 확인해 볼 만한 표시. 표시가 있다고 부정이라는 뜻은 아니다(판단은 운영자가 한다).
/** 굴림·적기 사이 간격이 지나치게 고른가(사람은 고민하는 시간이 들쭉날쭉하다) */
export function evenPace(trace) {
  let a = trace;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return false; } }
  if (!Array.isArray(a)) return false;
  const rolls = a.filter(e => e[1] === 'r'); // 칸을 적은 시각은 다음 굴림 때 함께 전해지므로 굴림끼리만 잰다
  if (rolls.length < 12) return false;
  const gaps = [];
  for (let i = 1; i < rolls.length; i++) gaps.push(rolls[i][0] - rolls[i - 1][0]);
  const mean = gaps.reduce((s, x) => s + x, 0) / gaps.length;
  const sd = Math.sqrt(gaps.reduce((s, x) => s + (x - mean) ** 2, 0) / gaps.length);
  return mean > 0 && sd / mean < 0.2;
}

export function auditFlags(r) {
  const f = [], ua = r.ua || '';
  const op = /^(removed|renamed|deleted):/.exec(r.err || '')?.[1];
  if (op) return ['op_' + op]; // 운영자가 한 일(시도·부정 표시가 아니다)
  if (r.err === 'held') f.push('held');                           // 기록이 멈춘 이름으로 시도함
  else if (r.err) f.push('rejected');                             // 서버가 받지 않음
  const why = /^blocked:(pc|webdriver|emulated|mouse_only|old_page|rate|name_taken)$/.exec(r.err || '')?.[1];
  if (why && why !== 'pc') f.push(why);
  if (!SITE_ORIGINS.includes(r.origin || '')) f.push('not_from_site'); // 게임 화면이 아닌 곳에서 보냄
  if (!/Mozilla/.test(ua)) f.push('not_browser');                 // 브라우저가 아닌 프로그램
  else if (/Headless|Playwright|Puppeteer|Selenium/i.test(ua)) f.push('auto_browser'); // 자동 조종 브라우저
  else if (!/Mobile|iPhone|iPad|Android/.test(ua)) f.push('pc');    // 휴대폰이 아님(참고용)
  if (r.moves) { // 판 내용 없이 시도만 남긴 줄은 걸린 시간을 따지지 않는다
    if (r.ts - r.issued < 60000) f.push('under_1min');            // 12칸을 1분 안에 끝냄
    else if (r.ts - r.issued > 600000) f.push('over_10min');      // 한 판에 10분 넘게 걸림(사람은 보통 3~5분)
  }
  if (!r.err && r.score >= 280) f.push('very_high');
  if (evenPace(r.trace)) f.push('even_pace');                     // 굴림·적기 간격이 기계처럼 고르다
  if (why === 'pc' && !f.includes('pc')) f.push('pc');
  return f;
}

// ---- 주사위는 서버가 굴린다 (2026-12-20) ----
// 예전에는 휴대폰이 눈을 정해 보냈고 서버는 점수 계산만 확인했다 → 지어낸 주사위로 만든 가짜 기록이 실제로 올라왔다.
// 이제 눈은 서버만 정하고, 화면은 '어느 주사위를 남길지'와 '어느 칸에 적을지'만 알려 준다.
const ROLLS = 3;
// 한 접속 주소(IP)가 시작할 수 있는 판 수. 이름을 바꿔 가며 끝없이 시작하는 것(행사 3판 제한 넘기·서버 채우기)을 막는다.
const IP_CAP = { main: { hour: 30, day: 120 }, event: { hour: 12, day: 12 } };
const NOTE_CAP = 6;       // 한 접속 주소가 한 시간에 남길 수 있는 '막힌 시도' 줄 수(증거 기록 밀어내기 방지)
const MAX_BODY = 16384;   // 요청 크기 한도(글자 수)
const LINK_MS = 48 * HOUR; // 멈춘 이름이 쓰던 접속 주소를 같은 사람으로 보는 기간
/** 접속 주소를 묶는 열쇠. IPv6 는 앞 64비트(한 기기·한 집)만 본다 */
export const ipKey = ip => (ip && ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip || '');
const CLIENT_MIN = 27; // 이 판(서버 주사위)을 아는 게임 화면 판 번호. 더 옛 화면은 새로 고침해야 기록 판을 받는다
const CAT_KEYS = new Set(CATEGORIES.map(c => c.key));
function die() { // 1~6 을 똑같은 확률로(치우침 없이)
  const b = new Uint8Array(1);
  for (;;) { crypto.getRandomValues(b); if (b[0] < 252) return 1 + (b[0] % 6); }
}

const kstDay = t => new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);

export function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  // 겉보기에 같은 이름(보이지 않는 글자·전각 글자·기호를 섞은 것)으로 여러 사람인 척하지 못하게: 글자·숫자·빈칸·_-. 만 남긴다
  const s = raw.slice(0, 200).normalize('NFKC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().normalize('NFC');
  return s.length >= 1 && s.length <= 10 ? s : null;
}

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tickets(
      token TEXT PRIMARY KEY, name TEXT, day TEXT, issued INTEGER, used INTEGER DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores(
      name TEXT PRIMARY KEY, score INTEGER, filled INTEGER, bonus INTEGER, ts INTEGER)`);
    // 규칙이 바뀌면 예전 점수는 비교할 수 없으므로 기록·판 수를 비우고 새로 시작한다.
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER)');
    // 판 기록(증거). 기록을 비울 때(DATA_EPOCH)도 이 표는 지우지 않는다.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS audit(
      id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT, name TEXT, score INTEGER, err TEXT,
      issued INTEGER, ts INTEGER, ua TEXT, origin TEXT, moves TEXT)`);
    // 기록 멈춤 명단. until 까지 기록 판을 받지 못한다. cleared 는 운영자가 풀어 준 시각(그 전의 판은 다시 세지 않는다)
    try { this.sql.exec('ALTER TABLE audit ADD COLUMN sig TEXT'); } catch { /* 이미 있음 */ } // 게임 화면이 보낸 기기 정보
    try { this.sql.exec('ALTER TABLE audit ADD COLUMN trace TEXT'); } catch { /* 이미 있음 */ } // 굴림마다의 시각·눈·남긴 주사위
    try { this.sql.exec('ALTER TABLE audit ADD COLUMN ip TEXT'); } catch { /* 이미 있음 */ }    // 접속 주소(운영자 열쇠로만 볼 수 있다)
    try { this.sql.exec('ALTER TABLE audit ADD COLUMN net TEXT'); } catch { /* 이미 있음 */ }   // 통신사·나라·도시
    try { this.sql.exec('ALTER TABLE tickets ADD COLUMN ip TEXT'); } catch { /* 이미 있음 */ }  // 판을 시작한 접속 주소
    // 진행 중인 판: 서버가 굴린 눈과 적은 칸. 표(token) 하나에 판 하나
    this.sql.exec(`CREATE TABLE IF NOT EXISTS games(
      token TEXT PRIMARY KEY, name TEXT, rolls INTEGER, dice TEXT, moves TEXT, log TEXT, t0 INTEGER, ts INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS holds(
      name TEXT PRIMARY KEY, until INTEGER, reason TEXT, ts INTEGER, n INTEGER DEFAULT 0, cleared INTEGER DEFAULT 0)`);
    try { this.sql.exec('ALTER TABLE holds ADD COLUMN ip TEXT'); } catch { /* 이미 있음 */ } // 자동 멈춤이 걸린 접속 주소(비어 있으면 이름 전체)
    // 이름 주인(행사 순위표): 그 이름을 처음 쓴 기기만 그 이름으로 기록 판을 받는다(남의 이름으로 하루 3판을 없애지 못하게)
    this.sql.exec('CREATE TABLE IF NOT EXISTS owners(name TEXT PRIMARY KEY, h TEXT, ts INTEGER, ip TEXT)');
    // 운영자가 바꾼 이름: 옛 이름으로 들어온 요청을 새 이름으로 이어 준다(폰에 옛 이름이 남아 있어도 기록이 갈리지 않게)
    this.sql.exec('CREATE TABLE IF NOT EXISTS aliases(old TEXT PRIMARY KEY, new TEXT, ts INTEGER)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS tickets_ip ON tickets(ip, issued)');
    // 대회 최종 순위: 마감 시각까지의 순위표를 한 번 찍어 둔다. 마감 뒤에도 판은 계속 기록되지만 이 표는 바뀌지 않는다(운영자가 지우거나 이름을 바꿀 때만)
    this.sql.exec('CREATE TABLE IF NOT EXISTS final(rank INTEGER PRIMARY KEY, name TEXT, score INTEGER, ts INTEGER)');
    // 로컬 시험 전용: 마감 시각을 당겨 본다(배포본에는 DEV_TEST 가 없어 쓰이지 않는다)
    this.testEnd = env.DEV_TEST === '1' ? this.sql.exec("SELECT v FROM meta WHERE k='test_end'").toArray()[0]?.v ?? null : null;
    const cur = this.sql.exec("SELECT v FROM meta WHERE k='rules'").toArray()[0]?.v ?? 1;
    if (cur !== RULES_VERSION) {
      this.sql.exec('DELETE FROM scores');
      this.sql.exec('DELETE FROM tickets');
      this.sql.exec("INSERT INTO meta(k,v) VALUES('rules',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", RULES_VERSION);
    }
    // 운영자가 기록을 비우기로 한 경우(DATA_EPOCH를 올림): 한 번만 비우고 표시해 둔다
    const epoch = this.sql.exec("SELECT v FROM meta WHERE k='epoch'").toArray()[0]?.v ?? 1;
    if (epoch !== DATA_EPOCH) {
      this.sql.exec('DELETE FROM scores');
      this.sql.exec('DELETE FROM tickets');
      this.sql.exec("INSERT INTO meta(k,v) VALUES('epoch',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", DATA_EPOCH);
    }
  }

  /** 기록이 멈춘 이름이면 풀리는 시각(ms), 아니면 0. 자동 가동 패턴이 새로 잡히면 여기서 멈춘다. (기본 순위표에서만 부른다) */
  heldUntil(name, ip, meta) {
    const now = Date.now();
    const h = this.sql.exec('SELECT * FROM holds WHERE name=?', name).toArray()[0];
    // 자동 멈춤은 걸린 접속 주소에서만 적용한다(남의 이름으로 판을 잔뜩 시작해 그 사람을 멈추게 하지 못하게)
    let until = h && h.until > now && (!h.ip || h.ip === ip) ? h.until : 0;
    if (!until && ip) { // 이름만 바꿔 계속하는 경우: 멈춘 이름이 쓰던 접속 주소에서 온 판도 멈춘다
      until = this.sql.exec(`SELECT MAX(h.until) AS u FROM holds h WHERE h.until > ? AND h.name <> ? AND (h.ip = ?
        OR ((h.ip IS NULL OR h.ip = '') AND EXISTS(SELECT 1 FROM tickets t WHERE t.name = h.name AND t.ip = ? AND t.issued > ?)))`,
        now, name, ip, ip, now - LINK_MS).one().u || 0;
    }
    if (!until && ip) {
      const since = Math.max(now - PACE.windowH * HOUR, h?.cleared ?? 0);
      const r = this.sql.exec('SELECT COUNT(*) AS n, COUNT(DISTINCT issued / 3600000) AS hrs FROM tickets WHERE name=? AND ip=? AND issued > ?', name, ip, since).one();
      if (isAutoPace(r)) {
        const n = (h?.n ?? 0) + 1;
        until = now + (n > 1 ? PACE.repeatH : PACE.holdH) * HOUR;
        this.setHold(name, until, `auto: ${r.n}판/${r.hrs}개 시간대(최근 ${PACE.windowH}시간)`, n, ip);
      }
    }
    if (until && meta) { // 멈춘 동안의 시도도 한 시간에 한 번 남긴다(어떤 기기에서 돌리는지 확인용)
      try {
        if (!this.sql.exec("SELECT 1 FROM audit WHERE name=? AND err='held' AND moves='' AND ts > ? LIMIT 1", name, now - HOUR).toArray().length) {
          this.sql.exec("INSERT INTO audit(token,name,score,err,issued,ts,ua,origin,moves,ip,net) VALUES('',?,NULL,'held',?,?,?,?,'',?,?)",
            name, now, now, String(meta.ua ?? '').slice(0, 160), String(meta.origin ?? '').slice(0, 80), meta.ip ?? '', meta.net ?? '');
        }
      } catch { /* 기록 실패는 무시 */ }
    }
    return until;
  }

  /** 막힌 시도 남기기(판 내용 없음). 같은 이름·같은 까닭은 한 시간에 한 번만 */
  note(name, err, meta) {
    const now = Date.now();
    try {
      if (this.sql.exec("SELECT 1 FROM audit WHERE name=? AND err=? AND moves='' AND ts > ? LIMIT 1", name, err, now - HOUR).toArray().length) return;
      if (meta?.ip && this.sql.exec("SELECT COUNT(*) AS n FROM audit WHERE ip=? AND moves='' AND ts > ?", meta.ip, now - HOUR).one().n >= NOTE_CAP) return;
      this.sql.exec("INSERT INTO audit(token,name,score,err,issued,ts,ua,origin,moves,sig,ip,net) VALUES('',?,NULL,?,?,?,?,?,'',?,?,?)",
        name, err, now, now, String(meta?.ua ?? '').slice(0, 160), String(meta?.origin ?? '').slice(0, 80), meta?.sig ? JSON.stringify(meta.sig) : '',
        meta?.ip ?? '', meta?.net ?? '');
      this.sql.exec('DELETE FROM audit WHERE id <= (SELECT MAX(id) FROM audit) - ?', AUDIT_KEEP);
    } catch { /* 기록 실패는 무시 */ }
  }

  setHold(name, until, reason, n, ip) {
    const now = Date.now();
    this.sql.exec(`INSERT INTO holds(name,until,reason,ts,n,cleared,ip) VALUES(?,?,?,?,?,0,?)
      ON CONFLICT(name) DO UPDATE SET until=excluded.until, reason=excluded.reason, ts=excluded.ts, n=excluded.n, ip=excluded.ip`,
      name, until, reason, now, n ?? 0, ip ?? '');
  }

  /** 운영자: hours > 0 이면 그만큼 멈추고, 0 이면 풀어 준다 */
  operatorHold(name, hours) {
    const now = Date.now();
    if (hours > 0) {
      const n = this.sql.exec('SELECT n FROM holds WHERE name=?', name).toArray()[0]?.n ?? 0;
      this.setHold(name, now + hours * HOUR, '운영자가 멈춤', n);
    } else {
      this.sql.exec('UPDATE holds SET until=?, cleared=?, reason=? WHERE name=?', now, now, '운영자가 풀어 줌', name);
    }
    return this.holds();
  }

  holds() {
    return this.sql.exec('SELECT name, until, reason, ts, n, ip FROM holds ORDER BY ts DESC LIMIT 100').toArray();
  }

  /** 멈춘 이름이 보낸 판: 순위표에는 안 올리고 내용만 남긴다 */
  heldSubmit(token, name, meta) {
    const now = Date.now();
    const { t } = this.checkTicket(token, name, now);
    if (!t) return;
    const g = this.loadGame(token);
    let score = null;
    try { score = scoreMoves(g?.moves ?? []).total; } catch { /* 점수를 못 내는 기록 */ }
    this.sql.exec('UPDATE tickets SET used=1 WHERE token=?', token);
    this.log(t, name, score, 'held', g?.moves ?? [], meta, now, g?.log);
  }

  /** 운영자: 순위표에서 한 이름의 기록을 지운다(판 기록은 남는다) */
  removeScore(name) {
    const row = this.sql.exec('SELECT name, score, ts FROM scores WHERE name=?', name).toArray()[0];
    const f = this.sql.exec('SELECT name, score, ts FROM final WHERE name=?', name).toArray()[0]; // 대회 최종 순위에 찍힌 기록
    if (!row && !f) return { removed: null };
    this.sql.exec('DELETE FROM scores WHERE name=?', name);
    let final = null;
    if (f && (!row || row.ts === f.ts)) { // 지운 기록이 곧 대회 기록 → 최종 순위에서도 뺀다(1위를 지우면 다음 사람이 최종 우승)
      this.sql.exec('DELETE FROM final WHERE name=?', name); final = 'removed';
    } else if (f) { // 지운 기록은 마감 뒤에 낸 것 → 대회 기록은 그대로 두고 순위표에 되돌려 놓는다
      this.sql.exec('INSERT INTO scores(name,score,filled,bonus,ts) VALUES(?,?,?,?,?)', f.name, f.score, CATEGORIES.length, 0, f.ts); final = 'kept';
    }
    this.note(name, `removed:${row?.score ?? f.score}`, { ua: '운영자', origin: '' });
    return { removed: row ?? f, final };
  }

  /** 지금 이 순위표의 규칙. 대회가 끝나면(ended) 하루 횟수 제한이 풀리고, 판은 계속 기록되지만 상품과는 무관하다 */
  phase(which, now = Date.now()) {
    const r = rule(which), endAt = r.endAt && this.testEnd != null ? this.testEnd : r.endAt;
    const ended = !!endAt && now >= endAt;
    if (ended) this.finalize(endAt, now);
    return { limit: ended ? 0 : r.limit, endAt, ended };
  }

  /** 마감 뒤 처음 한 번: 마감 시각까지의 순위를 최종 순위로 찍어 둔다. 마감 뒤의 판이 저장되기 전에 불린다(phase 를 거치므로) */
  finalize(endAt, now) {
    if (this.finalized) return;
    if (!this.sql.exec("SELECT 1 FROM meta WHERE k='final_at'").toArray().length) {
      const rows = this.sql.exec('SELECT name, score, ts FROM scores WHERE ts < ? ORDER BY score DESC, ts ASC LIMIT 100', endAt).toArray();
      this.sql.exec('DELETE FROM final');
      rows.forEach((r, i) => this.sql.exec('INSERT INTO final(rank,name,score,ts) VALUES(?,?,?,?)', i + 1, r.name, r.score, r.ts));
      this.sql.exec("INSERT INTO meta(k,v) VALUES('final_at',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", now);
    }
    this.finalized = true;
  }

  finalRows(n = TOP_N) {
    return this.sql.exec('SELECT name, score, ts FROM final ORDER BY rank LIMIT ?', n).toArray();
  }

  /** 운영자가 바꾼 이름이면 새 이름을, 아니면 그대로 돌려준다 */
  resolve(name) {
    return this.sql.exec('SELECT new FROM aliases WHERE old=?', name).toArray()[0]?.new ?? name;
  }

  /** 이름 변경 전 확인. has: 이 순위표에 옛 이름의 흔적이 있다, taken: 새 이름을 이미 누가 쓰고 있다 */
  renameCheck(old, to) {
    const any = (t, n) => this.sql.exec(`SELECT 1 FROM ${t} WHERE name=? LIMIT 1`, n).toArray().length > 0;
    return { has: any('scores', old) || any('owners', old) || any('tickets', old) || any('final', old), taken: any('scores', to) || any('owners', to) || any('final', to) };
  }

  /** 운영자: 이름 바꾸기. 점수·이름 주인·오늘 쓴 판 수·진행 중인 판·판 기록·기록 멈춤이 새 이름으로 옮겨 간다 */
  rename(old, to) {
    const now = Date.now();
    for (const t of ['scores', 'owners', 'holds']) { // 이름이 열쇠인 표: 새 이름이 이미 있으면(확인을 거쳤으니 없어야 한다) 옛 줄만 치운다
      this.sql.exec(`UPDATE OR IGNORE ${t} SET name=? WHERE name=?`, to, old);
      this.sql.exec(`DELETE FROM ${t} WHERE name=?`, old);
    }
    for (const t of ['tickets', 'games', 'final']) this.sql.exec(`UPDATE ${t} SET name=? WHERE name=?`, to, old);
    // 판 기록도 새 이름으로 옮기되, '이름을 바꿨다'는 운영 기록은 그때 이름 그대로 둔다(언제 무엇에서 무엇으로 바꿨는지 남게)
    this.sql.exec("UPDATE audit SET name=? WHERE name=? AND (err IS NULL OR err NOT LIKE 'renamed:%')", to, old);
    this.sql.exec('DELETE FROM aliases WHERE old=?', to);              // 새 이름은 이제 진짜 이름이다(되돌리기 포함)
    this.sql.exec('UPDATE aliases SET new=? WHERE new=?', to, old);    // 예전에 옛 이름으로 바꿔 둔 이름들도 따라온다
    this.sql.exec('INSERT OR REPLACE INTO aliases(old,new,ts) VALUES(?,?,?)', old, to, now);
    this.note(to, `renamed:${old}`, { ua: '운영자', origin: '' });
    return { ok: true };
  }

  /** 운영자: 이름 삭제. 순위표 점수와 이름 주인, 이름 변경 연결을 지운다(판 기록과 오늘 쓴 판 수는 남는다) */
  removeName(name) {
    const score = this.sql.exec('SELECT score FROM scores WHERE name=?', name).toArray()[0]?.score ?? null;
    const owner = this.sql.exec('SELECT 1 FROM owners WHERE name=?', name).toArray().length > 0;
    const alias = this.sql.exec('SELECT 1 FROM aliases WHERE old=? OR new=? LIMIT 1', name, name).toArray().length > 0;
    const inFinal = this.sql.exec('SELECT 1 FROM final WHERE name=?', name).toArray().length > 0;
    if (score === null && !owner && !alias && !inFinal) return { deleted: null };
    this.sql.exec('DELETE FROM scores WHERE name=?', name);
    this.sql.exec('DELETE FROM final WHERE name=?', name); // 대회 최종 순위에서도 뺀다
    this.sql.exec('DELETE FROM owners WHERE name=?', name);
    this.sql.exec('DELETE FROM aliases WHERE old=? OR new=?', name, name);
    this.note(name, `deleted:${score ?? '-'}`, { ua: '운영자', origin: '' });
    return { deleted: { name, score, owner } };
  }

  /** 운영자 화면의 이름 목록: 순위표에 점수가 있거나 이름 주인이 있는 이름 */
  names() {
    const m = new Map();
    for (const r of this.sql.exec('SELECT name, score, ts FROM scores ORDER BY score DESC, ts ASC LIMIT 300').toArray()) m.set(r.name, { name: r.name, score: r.score, ts: r.ts });
    for (const o of this.sql.exec('SELECT name, ts, ip FROM owners ORDER BY ts DESC LIMIT 300').toArray()) {
      m.set(o.name, { ...(m.get(o.name) ?? { name: o.name, score: null }), owner: true, since: o.ts, ip: o.ip });
    }
    return { names: [...m.values()], aliases: this.sql.exec('SELECT old, new, ts FROM aliases ORDER BY ts DESC LIMIT 100').toArray() };
  }

  // 시험용(로컬에서만): 마감 시각을 바꾼다. 찍어 둔 최종 순위도 지워 다시 찍히게 한다
  testEndAt(at) {
    this.sql.exec("DELETE FROM meta WHERE k IN ('test_end','final_at')");
    this.sql.exec('DELETE FROM final');
    if (at != null) this.sql.exec("INSERT INTO meta(k,v) VALUES('test_end',?)", Number(at));
    this.testEnd = at != null ? Number(at) : null; this.finalized = false;
    return { ok: true, testEnd: this.testEnd };
  }

  // 시험용(로컬에서만): 과거 시각의 판 시작 기록을 넣는다
  // 시험용(로컬에서만): 순위표에 점수를 직접 넣는다
  seedScore(name, score, ts) {
    this.sql.exec(`INSERT INTO scores(name,score,filled,bonus,ts) VALUES(?,?,?,?,?)
      ON CONFLICT(name) DO UPDATE SET score=excluded.score, ts=excluded.ts`, name, score, CATEGORIES.length, 0, ts);
    return { ok: true };
  }

  seed(name, issued, ip) {
    for (const t of issued) this.sql.exec('INSERT INTO tickets(token,name,day,issued,ip) VALUES(?,?,?,?,?)', crypto.randomUUID(), name, kstDay(t), t, ip ?? '');
    return { ok: true, n: issued.length };
  }

  usedToday(name, now) {
    return this.sql.exec('SELECT COUNT(*) AS n FROM tickets WHERE name=? AND day=?', name, kstDay(now)).one().n;
  }

  quota(name, which) {
    const now = Date.now(), { limit, ended } = this.phase(which, now);
    if (!limit) return { closed: false, unlimited: true, remaining: null, limit: 0, ...(ended ? { ended: true } : {}) }; // 대회가 끝난 뒤에는 횟수 제한 없이 계속 기록된다
    return { closed: false, remaining: Math.max(0, limit - this.usedToday(name, now)), limit };
  }

  /** 게임 화면이 묻는 남은 판 수. 운영자가 이름을 바꿨으면 새 이름도 알려 준다(화면이 저장된 이름을 고친다) */
  quotaFor(asked, which) {
    const name = this.resolve(asked);
    return { ...this.quota(name, which), ...(name !== asked ? { renamed: name } : {}) };
  }

  /** 행사 순위표: 그 이름을 처음 쓴 기기인지. 처음이면 주인으로 적어 둔다 */
  ownerOk(name, devHash, ip, now) {
    const o = this.sql.exec('SELECT h FROM owners WHERE name=?', name).toArray()[0];
    if (!o) { this.sql.exec('INSERT INTO owners(name,h,ts,ip) VALUES(?,?,?,?)', name, devHash, now, ip ?? ''); return true; }
    return o.h === devHash;
  }

  /** 운영자: 이름 주인 지우기(휴대폰을 바꿨거나 다른 사람이 먼저 차지한 경우). 다음에 그 이름으로 시작하는 기기가 주인이 된다 */
  unlock(name) {
    this.sql.exec('DELETE FROM owners WHERE name=?', name);
    return { owners: this.owners() };
  }

  owners() {
    return this.sql.exec('SELECT name, ts, ip FROM owners ORDER BY ts DESC LIMIT 200').toArray();
  }

  start(name, which, ip, devHash) {
    const q = this.quota(name, which);
    if (q.closed) return { ...q, token: null };
    if (ip) { // 한 접속 주소가 시작할 수 있는 판 수
      const cap = (!q.ended && IP_CAP[which]) || IP_CAP.main, t0 = Date.now();
      const c = this.sql.exec('SELECT SUM(issued > ?) AS h, COUNT(*) AS d FROM tickets WHERE ip=? AND issued > ?', t0 - HOUR, ip, t0 - 24 * HOUR).one();
      if ((c.h || 0) >= cap.hour || c.d >= cap.day) return { token: null, error: 'blocked', why: 'rate' };
    }
    if (q.limit && !devHash) return { token: null, error: 'blocked', why: 'old_page' }; // 기기 표시를 보내지 않는 옛 화면
    if (q.limit && !this.ownerOk(name, devHash, ip, Date.now())) return { token: null, error: 'blocked', why: 'name_taken' };
    if (!q.unlimited && q.remaining <= 0) return { ...q, token: null };
    const now = Date.now();
    // 지난 표는 치운다(오늘 횟수는 오늘 표만 세고, 표는 3시간 뒤면 못 쓴다)
    this.sql.exec('DELETE FROM tickets WHERE issued < ?', now - 2 * 24 * 3600 * 1000);
    this.sql.exec('DELETE FROM games WHERE ts < ?', now - 2 * 24 * 3600 * 1000);
    const token = crypto.randomUUID();
    this.sql.exec('INSERT INTO tickets(token,name,day,issued,ip) VALUES(?,?,?,?,?)', token, name, kstDay(now), now, ip ?? '');
    return { ...q, remaining: q.unlimited ? null : q.remaining - 1, token };
  }

  // 판 기록 남기기. 여기서 문제가 생겨도 점수 저장은 그대로 되어야 한다.
  log(t, name, score, err, moves, meta, now, trace) {
    try {
      // 규칙에 안 맞는 기록은 표 한 장당 한 번만 남긴다(같은 요청을 되풀이해 기록을 밀어내지 못하게)
      if (err && this.sql.exec('SELECT 1 FROM audit WHERE token=? AND err IS NOT NULL LIMIT 1', t.token).toArray().length) return;
      let text = '';
      try { text = (JSON.stringify(moves) ?? '').slice(0, 1500); } catch { /* 글자로 못 바꾸는 값 */ }
      this.sql.exec('INSERT INTO audit(token,name,score,err,issued,ts,ua,origin,moves,sig,trace,ip,net) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        t.token, name, score, err, t.issued, now,
        String(meta?.ua ?? '').slice(0, 160), String(meta?.origin ?? '').slice(0, 80), text, meta?.sig ? JSON.stringify(meta.sig) : '',
        trace ? JSON.stringify(trace).slice(0, 4000) : '', meta?.ip ?? '', meta?.net ?? '');
      this.sql.exec('DELETE FROM audit WHERE id <= (SELECT MAX(id) FROM audit) - ?', AUDIT_KEEP);
    } catch { /* 기록 실패는 무시 */ }
  }

  // ---- 진행 중인 판 ----
  loadGame(token) {
    const r = this.sql.exec('SELECT * FROM games WHERE token=?', token).toArray()[0];
    if (!r) return null;
    return { rolls: r.rolls, dice: r.dice ? JSON.parse(r.dice) : null, moves: JSON.parse(r.moves), log: JSON.parse(r.log), t0: r.t0 };
  }

  saveGame(token, name, g, now) {
    this.sql.exec(`INSERT INTO games(token,name,rolls,dice,moves,log,t0,ts) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(token) DO UPDATE SET rolls=excluded.rolls, dice=excluded.dice, moves=excluded.moves, log=excluded.log, ts=excluded.ts`,
      token, name, g.rolls, g.dice ? JSON.stringify(g.dice) : '', JSON.stringify(g.moves), JSON.stringify(g.log), g.t0, now);
  }

  gameState(g) { // 화면이 어긋났을 때 서버 기준으로 다시 맞추라고 돌려주는 값
    return { moves: g.moves, rolls: g.rolls, dice: g.dice };
  }

  /** cells: 화면이 지금까지 적은 칸(순서대로). 서버가 딱 한 칸 뒤처져 있으면 그 칸을 지금 굴려 둔 눈으로 적는다 */
  applyCells(g, cells, now) {
    if (!Array.isArray(cells) || cells.length > CATEGORIES.length) return false;
    const done = g.moves.map(m => m.c);
    if (cells.length < done.length || done.some((c, i) => cells[i] !== c)) return false;
    if (cells.length === done.length) return true;
    const c = cells[done.length];
    if (cells.length !== done.length + 1 || !g.dice || !CAT_KEYS.has(c) || done.includes(c)) return false;
    g.moves.push({ c, d: g.dice });
    g.log.push([now - g.t0, 's', c]);
    g.dice = null; g.rolls = 0;
    return true;
  }

  checkTicket(token, name, now) {
    const t = this.sql.exec('SELECT * FROM tickets WHERE token=?', token).toArray()[0];
    if (!t || t.name !== name) return { error: 'bad_ticket' };
    if (t.used) return { error: 'already_submitted' };
    if (now - t.issued > TICKET_TTL) return { error: 'expired' };
    return { t };
  }

  /** 굴리기. n: 이번 차례의 몇 번째 굴림인지(1~3), keep: 남길 주사위(참/거짓 5개) */
  roll(token, name, cells, n, keep) {
    name = this.resolve(name); // 운영자가 판 도중에 이름을 바꿨어도 하던 판은 이어진다
    const now = Date.now();
    const { t, error } = this.checkTicket(token, name, now);
    if (error) return { error };
    const g = this.loadGame(token) ?? { rolls: 0, dice: null, moves: [], log: [], t0: now };
    const okCells = this.applyCells(g, cells, now);
    const fail = () => { if (okCells) this.saveGame(token, name, g, now); return { error: 'out_of_sync', state: this.gameState(g) }; };
    if (!okCells || g.moves.length >= CATEGORIES.length) return fail();
    if (g.dice && n === g.rolls) { // 응답을 못 받고 같은 굴림을 다시 물어본 경우: 굴려 둔 눈을 그대로 돌려준다
      this.saveGame(token, name, g, now);
      return { dice: g.dice, rollsLeft: ROLLS - g.rolls, again: true };
    }
    if (n !== g.rolls + 1 || g.rolls >= ROLLS) return fail();
    let dice, mask = '';
    if (!g.dice) dice = [die(), die(), die(), die(), die()];
    else {
      if (!Array.isArray(keep) || keep.length !== 5 || keep.every(Boolean)) return fail();
      dice = g.dice.map((v, i) => (keep[i] ? v : die()));
      mask = keep.map(k => (k ? '1' : '0')).join('');
    }
    g.dice = dice; g.rolls++;
    g.log.push([now - g.t0, 'r', dice.join(''), mask]);
    this.saveGame(token, name, g, now);
    return { dice, rollsLeft: ROLLS - g.rolls };
  }

  submit(token, name, cells, meta, which) {
    const now = Date.now();
    this.phase(which, now); // 마감이 지났으면 이 판을 저장하기 전에 최종 순위부터 찍어 둔다
    const { t, error } = this.checkTicket(token, name, now);
    if (error) return { error };
    const g = this.loadGame(token);
    if (!g) { // 서버가 굴린 적이 없는 판(옛 화면이거나, 지어낸 기록)
      this.log(t, name, null, 'no_game', cells, meta, now);
      return { error: 'bad_moves' };
    }
    if (!this.applyCells(g, cells, now)) return { error: 'out_of_sync', state: this.gameState(g) };
    this.saveGame(token, name, g, now);
    const moves = g.moves, trace = g.log;
    let r;
    try { r = scoreMoves(moves); } catch { this.log(t, name, null, 'bad_moves', moves, meta, now, trace); return { error: 'bad_moves' }; }
    if (r.total > MAX_SCORE || r.filled !== CATEGORIES.length) return { error: 'not_finished' };
    const dev = deviceReason(meta?.ua || '', meta?.sig, true);
    if (dev) { // 휴대폰이 아니거나 자동 조종으로 보이는 판
      this.log(t, name, r.total, 'blocked:' + dev, moves, meta, now, trace);
      return { error: 'blocked', why: dev };
    }
    if (now - t.issued < MIN_GAME_MS) { // 1분 안에 12칸을 끝낼 수는 없다
      this.log(t, name, r.total, 'too_fast', moves, meta, now, trace);
      return { error: 'too_fast' };
    }
    this.sql.exec('UPDATE tickets SET used=1 WHERE token=?', token);
    this.log(t, name, r.total, null, moves, meta, now, trace);

    const prev = this.sql.exec('SELECT score FROM scores WHERE name=?', name).toArray()[0];
    const improved = !prev || r.total > prev.score;
    if (improved) {
      this.sql.exec(`INSERT INTO scores(name,score,filled,bonus,ts) VALUES(?,?,?,?,?)
        ON CONFLICT(name) DO UPDATE SET score=excluded.score, filled=excluded.filled, bonus=excluded.bonus, ts=excluded.ts`,
        name, r.total, r.filled, 0, now);
    }
    const mine = this.sql.exec('SELECT score, ts FROM scores WHERE name=?', name).one();
    const rank = 1 + this.sql.exec('SELECT COUNT(*) AS n FROM scores WHERE score>? OR (score=? AND ts<?)',
      mine.score, mine.score, mine.ts).one().n;
    return { score: r.total, best: mine.score, improved, rank };
  }

  // 운영자 확인용: 최근 판 기록 + 이름별 하루 시작/제출 판 수(표는 이틀쯤 지나면 치워진다)
  audit(limit, name) {
    const n = Math.min(Math.max(Number(limit) || 300, 1), 1000);
    const rows = this.sql.exec(
      'SELECT id, name, score, err, issued, ts, ua, origin, moves, sig, trace, ip, net FROM audit ORDER BY id DESC LIMIT ?', n).toArray();
    const starts = this.sql.exec(`SELECT name, day, COUNT(*) AS started, SUM(used) AS submitted
      FROM tickets GROUP BY name, day ORDER BY day DESC, started DESC LIMIT 300`).toArray();
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM audit').one().n;
    // 이름을 주면 그 이름이 판을 시작한 시각을 모두 돌려준다(시간대·간격 확인용)
    const tickets = name ? this.sql.exec('SELECT issued, used, ip FROM tickets WHERE name=? ORDER BY issued', name).toArray() : undefined;
    // 같은 접속 주소에서 판을 시작한 이름들(한 사람이 여러 이름을 쓰는지 확인용)
    const shared = this.sql.exec(`SELECT ip, GROUP_CONCAT(DISTINCT name) AS names, COUNT(*) AS n FROM tickets
      WHERE ip IS NOT NULL AND ip<>'' GROUP BY ip HAVING COUNT(DISTINCT name) > 1 ORDER BY n DESC LIMIT 50`).toArray();
    return {
      total, starts, tickets, shared, ...this.names(),
      final: this.finalRows(100), finalAt: this.sql.exec("SELECT v FROM meta WHERE k='final_at'").toArray()[0]?.v ?? null,
      rows: rows.map(r => {
        let moves = null, trace = null;
        try { moves = JSON.parse(r.moves); } catch { /* 잘린 기록 */ }
        try { trace = r.trace ? JSON.parse(r.trace) : null; } catch { /* 잘린 기록 */ }
        return { ...r, moves, trace, raw: moves ? undefined : r.moves, sec: Math.round((r.ts - r.issued) / 1000), flags: auditFlags(r) };
      }),
    };
  }

  top(which) {
    const rows = this.sql.exec('SELECT name, score, ts FROM scores ORDER BY score DESC, ts ASC LIMIT ?', TOP_N).toArray();
    const { endAt, ended } = this.phase(which);
    // closed 는 옛 화면용(마감 뒤에도 순위표는 계속 열려 있다). ended: 대회 종료, final: 마감 시각 기준 최종 순위(첫 줄이 최종 우승)
    return { rows, closed: false, endAt, ...(ended ? { ended: true, final: this.finalRows() } : {}) };
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Audit-Key',
};
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
});

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    // 순위표는 둘: 기본(main)과 행사 전용(event, 상품이 걸린 주소). 기록·하루 횟수가 서로 섞이지 않는다
    const which = url.searchParams.get('board') === 'event' ? 'event' : 'main';
    const board = env.BOARD.get(env.BOARD.idFromName(which));
    const mainBoard = which === 'main' ? board : env.BOARD.get(env.BOARD.idFromName('main')); // 기록 멈춤 명단은 기본 순위표에 둔다
    try {
      if (req.method === 'GET' && url.pathname === '/api/top') return json(await board.top(which));
      if (req.method === 'GET' && url.pathname === '/api/quota') {
        const name = cleanName(url.searchParams.get('name'));
        return name ? json(await board.quotaFor(name, which)) : json({ error: 'bad_name' }, 400);
      }
      if (req.method === 'GET' && url.pathname === '/api/audit') {
        const key = req.headers.get('X-Audit-Key') || url.searchParams.get('key');
        if (!(await okKey(key))) return json({ error: 'not_found' }, 404);
        return json({ board: which, now: Date.now(), holds: await mainBoard.holds(), owners: await board.owners(),
          ...(await board.audit(url.searchParams.get('limit'), cleanName(url.searchParams.get('name')))) });
      }
      if (req.method === 'POST' && url.pathname === '/api/hold') { // 운영자: 이름 기록 멈춤/풀기
        if (!(await okKey(req.headers.get('X-Audit-Key')))) return json({ error: 'not_found' }, 404);
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name), hours = Math.min(Math.max(Number(body?.hours) || 0, 0), 24 * 30);
        if (!name) return json({ error: 'bad_name' }, 400);
        return json({ holds: await mainBoard.operatorHold(name, hours) });
      }
      if (req.method === 'POST' && url.pathname === '/api/unlock') { // 운영자: 이름 주인 지우기
        if (!(await okKey(req.headers.get('X-Audit-Key')))) return json({ error: 'not_found' }, 404);
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name);
        if (!name) return json({ error: 'bad_name' }, 400);
        return json(await board.unlock(name));
      }
      if (req.method === 'POST' && url.pathname === '/api/remove') { // 운영자: 순위표에서 이름 지우기
        if (!(await okKey(req.headers.get('X-Audit-Key')))) return json({ error: 'not_found' }, 404);
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name);
        if (!name) return json({ error: 'bad_name' }, 400);
        return json(await board.removeScore(name));
      }
      if (req.method === 'POST' && url.pathname === '/api/rename') { // 운영자: 이름 바꾸기(폰에 저장된 이름은 두 순위표가 함께 쓰므로 두 곳을 같이 바꾼다)
        if (!(await okKey(req.headers.get('X-Audit-Key')))) return json({ error: 'not_found' }, 404);
        const body = await req.json().catch(() => null);
        const old = cleanName(body?.name), to = cleanName(body?.to);
        if (!old || !to) return json({ error: 'bad_name' }, 400);
        if (old === to) return json({ error: 'same' }, 400);
        const eventBoard = env.BOARD.get(env.BOARD.idFromName('event'));
        const [e, m] = await Promise.all([eventBoard.renameCheck(old, to), mainBoard.renameCheck(old, to)]);
        if (!e.has && !m.has) return json({ error: 'no_such' }, 400);
        if (e.taken || m.taken) return json({ error: 'exists', where: e.taken ? 'event' : 'main' }, 409);
        await Promise.all([eventBoard.rename(old, to), mainBoard.rename(old, to)]);
        return json({ ok: true, moved: { event: e.has, main: m.has } });
      }
      if (req.method === 'POST' && url.pathname === '/api/delete-name') { // 운영자: 이름 삭제(고른 순위표에서만)
        if (!(await okKey(req.headers.get('X-Audit-Key')))) return json({ error: 'not_found' }, 404);
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name);
        if (!name) return json({ error: 'bad_name' }, 400);
        return json(await board.removeName(name));
      }
      if (env.DEV_TEST === '1' && req.method === 'POST' && url.pathname === '/api/_end') { // 로컬 시험 전용: 마감 시각을 당기거나(at) 되돌린다(at 없음)
        const body = await req.json().catch(() => null);
        return json(await board.testEndAt(body?.at ?? null));
      }
      if (env.DEV_TEST === '1' && req.method === 'POST' && url.pathname === '/api/_seed') { // 로컬 시험 전용(배포본에는 이 값이 없다)
        const body = await req.json().catch(() => null);
        if (body?.score != null) return json(await board.seedScore(cleanName(body.name), Number(body.score), Number(body.ts) || Date.now()));
        return json(await board.seed(cleanName(body?.name), body.issued, body.ip));
      }
      if (req.method === 'POST' && ['/api/start', '/api/roll', '/api/submit'].includes(url.pathname)) {
        const text = await req.text().catch(() => '');
        if (text.length > MAX_BODY) return json({ error: 'too_large' }, 413);
        let body = null;
        try { body = JSON.parse(text); } catch { /* 읽을 수 없는 요청 */ }
        if (!body || typeof body !== 'object') return json({ error: 'bad_request' }, 400);
        const asked = cleanName(body.name);
        if (!asked) return json({ error: 'bad_name' }, 400);
        // 운영자가 이름을 바꿨으면 새 이름으로 이어 준다. 굴리기는 서버 안에서 풀어 한 번 덜 오간다(굴림이 느려지지 않게)
        const name = url.pathname === '/api/roll' ? asked : await board.resolve(asked);
        const tell = r => (name !== asked ? { ...r, renamed: name } : r); // 게임 화면이 저장된 이름을 고치도록 알려 준다
        const cf = req.cf || {};
        const meta = { ua: req.headers.get('User-Agent') || '', origin: req.headers.get('Origin') || '', sig: cleanSig(body.env),
          ip: ((env.DEV_TEST === '1' && req.headers.get('X-Test-IP')) || req.headers.get('CF-Connecting-IP') || '').slice(0, 45),
          net: [cf.asOrganization, cf.country, cf.city].filter(Boolean).join(' / ').slice(0, 80) };
        const why = blockReason(meta, env)
          || (url.pathname !== '/api/submit' ? deviceReason(meta.ua, meta.sig, false) : null)
          || (url.pathname === '/api/start' && !(Number(body.v) >= CLIENT_MIN) ? 'old_page' : null);
        if (why) { // 게임 화면·브라우저가 아닌 곳, 휴대폰이 아닌 기기, 자동 조종 브라우저
          await board.note(name, 'blocked:' + why, meta);
          return json({ error: 'blocked', why }, 403);
        }
        const ipk = ipKey(meta.ip);
        const held = await mainBoard.heldUntil(name, ipk, url.pathname === '/api/start' ? meta : null);
        if (url.pathname === '/api/start') {
          if (held) return json(tell({ token: null, held: true, heldUntil: held }));
          const dev = typeof body.dev === 'string' && /^[0-9a-f]{16,64}$/.test(body.dev) ? await sha256(body.dev) : '';
          const r = await board.start(name, which, ipk, dev);
          if (r.error === 'blocked') await board.note(name, 'blocked:' + r.why, meta);
          return json(tell(r));
        }
        if (typeof body.token !== 'string') return json({ error: 'bad_ticket' }, 400);
        if (url.pathname === '/api/roll') {
          const r = await board.roll(body.token, name, body.cells, Number(body.n), body.keep);
          return json(r, r.error ? 400 : 200);
        }
        if (held) { // 멈춘 이름: 순위표에는 올리지 않고 내용만 남긴다
          await board.heldSubmit(body.token, name, meta);
          return json({ error: 'held', heldUntil: held }, 400);
        }
        const r = await board.submit(body.token, name, body.cells, meta, which);
        return json(tell(r), r.error ? 400 : 200);
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server' }, 500);
    }
  },
};
