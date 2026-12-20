// 야추 순위표 서버 (Cloudflare Worker + SQLite Durable Object)
//  GET  /api/top             상위 30명
//  GET  /api/quota?name=     오늘 남은 기록 판 수
//  POST /api/start  {name}   기록 판 시작 → 1회용 표(token) 발급
//  모든 주소에 ?board=event 를 붙이면 행사 전용 순위표(하루 3판·12-31 마감), 없으면 기본 순위표(횟수 제한·마감 없음)
//  POST /api/submit {token, name, moves}  서버가 점수를 다시 계산해 저장(이름별 최고 점수만)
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
const AUDIT_KEY_HASH = '3b150894dff66dcf7122a9e87ceb01392268ae29b3cee5f867504e15523e36d9';
const SITE_ORIGINS = ['https://jtaechul.github.io', 'http://localhost:8000', 'http://127.0.0.1:8000'];

async function okKey(k) {
  if (typeof k !== 'string' || k.length < 20 || k.length > 100) return false;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('') === AUDIT_KEY_HASH;
}

// 사람이 확인해 볼 만한 표시. 표시가 있다고 부정이라는 뜻은 아니다(판단은 운영자가 한다).
export function auditFlags(r) {
  const f = [], ua = r.ua || '';
  if (r.err) f.push('rejected');                                  // 규칙에 안 맞는 기록을 보냄
  if (!SITE_ORIGINS.includes(r.origin || '')) f.push('not_from_site'); // 게임 화면이 아닌 곳에서 보냄
  if (!/Mozilla/.test(ua)) f.push('not_browser');                 // 브라우저가 아닌 프로그램
  else if (/Headless|Playwright|Puppeteer|Selenium/i.test(ua)) f.push('auto_browser'); // 자동 조종 브라우저
  else if (!/Mobile|iPhone|iPad|Android/.test(ua)) f.push('pc');    // 휴대폰이 아님(참고용)
  if (r.ts - r.issued < 60000) f.push('under_1min');              // 12칸을 1분 안에 끝냄
  if (!r.err && r.score >= 280) f.push('very_high');
  return f;
}

const kstDay = t => new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);

export function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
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

  usedToday(name, now) {
    return this.sql.exec('SELECT COUNT(*) AS n FROM tickets WHERE name=? AND day=?', name, kstDay(now)).one().n;
  }

  quota(name, which) {
    const now = Date.now(), { limit, endAt } = rule(which);
    if (endAt && now >= endAt) return { closed: true, remaining: 0, limit };
    if (!limit) return { closed: false, unlimited: true, remaining: null, limit: 0 };
    return { closed: false, remaining: Math.max(0, limit - this.usedToday(name, now)), limit };
  }

  start(name, which) {
    const q = this.quota(name, which);
    if (q.closed || (!q.unlimited && q.remaining <= 0)) return { ...q, token: null };
    const now = Date.now();
    // 지난 표는 치운다(오늘 횟수는 오늘 표만 세고, 표는 3시간 뒤면 못 쓴다)
    this.sql.exec('DELETE FROM tickets WHERE issued < ?', now - 2 * 24 * 3600 * 1000);
    const token = crypto.randomUUID();
    this.sql.exec('INSERT INTO tickets(token,name,day,issued) VALUES(?,?,?,?)', token, name, kstDay(now), now);
    return { ...q, remaining: q.unlimited ? null : q.remaining - 1, token };
  }

  // 판 기록 남기기. 여기서 문제가 생겨도 점수 저장은 그대로 되어야 한다.
  log(t, name, score, err, moves, meta, now) {
    try {
      // 규칙에 안 맞는 기록은 표 한 장당 한 번만 남긴다(같은 요청을 되풀이해 기록을 밀어내지 못하게)
      if (err && this.sql.exec('SELECT 1 FROM audit WHERE token=? AND err IS NOT NULL LIMIT 1', t.token).toArray().length) return;
      let text = '';
      try { text = (JSON.stringify(moves) ?? '').slice(0, 1500); } catch { /* 글자로 못 바꾸는 값 */ }
      this.sql.exec('INSERT INTO audit(token,name,score,err,issued,ts,ua,origin,moves) VALUES(?,?,?,?,?,?,?,?,?)',
        t.token, name, score, err, t.issued, now,
        String(meta?.ua ?? '').slice(0, 160), String(meta?.origin ?? '').slice(0, 80), text);
      this.sql.exec('DELETE FROM audit WHERE id <= (SELECT MAX(id) FROM audit) - ?', AUDIT_KEEP);
    } catch { /* 기록 실패는 무시 */ }
  }

  submit(token, name, moves, meta) {
    const now = Date.now();
    const t = this.sql.exec('SELECT * FROM tickets WHERE token=?', token).toArray()[0];
    if (!t || t.name !== name) return { error: 'bad_ticket' };
    if (t.used) return { error: 'already_submitted' };
    if (now - t.issued > TICKET_TTL) return { error: 'expired' };
    let r;
    try { r = scoreMoves(moves); } catch { this.log(t, name, null, 'bad_moves', moves, meta, now); return { error: 'bad_moves' }; }
    if (r.total > MAX_SCORE || r.filled !== CATEGORIES.length) {
      this.log(t, name, r.total, 'bad_moves', moves, meta, now);
      return { error: 'bad_moves' };
    }
    this.sql.exec('UPDATE tickets SET used=1 WHERE token=?', token);
    this.log(t, name, r.total, null, moves.map(m => ({ c: m.c, d: m.d })), meta, now); // 칸과 주사위만 남긴다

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
      'SELECT id, name, score, err, issued, ts, ua, origin, moves FROM audit ORDER BY id DESC LIMIT ?', n).toArray();
    const starts = this.sql.exec(`SELECT name, day, COUNT(*) AS started, SUM(used) AS submitted
      FROM tickets GROUP BY name, day ORDER BY day DESC, started DESC LIMIT 300`).toArray();
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM audit').one().n;
    // 이름을 주면 그 이름이 판을 시작한 시각을 모두 돌려준다(시간대·간격 확인용)
    const tickets = name ? this.sql.exec('SELECT issued, used FROM tickets WHERE name=? ORDER BY issued', name).toArray() : undefined;
    return {
      total, starts, tickets,
      rows: rows.map(r => {
        let moves = null;
        try { moves = JSON.parse(r.moves); } catch { /* 잘린 기록 */ }
        return { ...r, moves, raw: moves ? undefined : r.moves, sec: Math.round((r.ts - r.issued) / 1000), flags: auditFlags(r) };
      }),
    };
  }

  top(which) {
    const rows = this.sql.exec('SELECT name, score, ts FROM scores ORDER BY score DESC, ts ASC LIMIT ?', TOP_N).toArray();
    const { endAt } = rule(which);
    return { rows, closed: !!endAt && Date.now() >= endAt, endAt };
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
    try {
      if (req.method === 'GET' && url.pathname === '/api/top') return json(await board.top(which));
      if (req.method === 'GET' && url.pathname === '/api/quota') {
        const name = cleanName(url.searchParams.get('name'));
        return name ? json(await board.quota(name, which)) : json({ error: 'bad_name' }, 400);
      }
      if (req.method === 'GET' && url.pathname === '/api/audit') {
        const key = req.headers.get('X-Audit-Key') || url.searchParams.get('key');
        if (!(await okKey(key))) return json({ error: 'not_found' }, 404);
        return json({ board: which, now: Date.now(), ...(await board.audit(url.searchParams.get('limit'), cleanName(url.searchParams.get('name')))) });
      }
      if (req.method === 'POST' && (url.pathname === '/api/start' || url.pathname === '/api/submit')) {
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name);
        if (!name) return json({ error: 'bad_name' }, 400);
        if (url.pathname === '/api/start') return json(await board.start(name, which));
        if (typeof body.token !== 'string') return json({ error: 'bad_ticket' }, 400);
        const meta = { ua: req.headers.get('User-Agent') || '', origin: req.headers.get('Origin') || '' };
        const r = await board.submit(body.token, name, body.moves, meta);
        return json(r, r.error ? 400 : 200);
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server', message: String(e?.message || e) }, 500);
    }
  },
};
