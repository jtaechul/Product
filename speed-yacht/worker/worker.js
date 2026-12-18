// 야추 순위표 서버 (Cloudflare Worker + SQLite Durable Object)
//  GET  /api/top             상위 30명
//  GET  /api/quota?name=     오늘 남은 기록 판 수
//  POST /api/start  {name}   기록 판 시작 → 1회용 표(token) 발급
//  모든 주소에 ?board=event 를 붙이면 행사 전용 순위표(하루 3판·12-31 마감), 없으면 기본 순위표(횟수 제한·마감 없음)
//  POST /api/submit {token, name, moves}  서버가 점수를 다시 계산해 저장(이름별 최고 점수만)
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

  submit(token, name, moves) {
    const now = Date.now();
    const t = this.sql.exec('SELECT * FROM tickets WHERE token=?', token).toArray()[0];
    if (!t || t.name !== name) return { error: 'bad_ticket' };
    if (t.used) return { error: 'already_submitted' };
    if (now - t.issued > TICKET_TTL) return { error: 'expired' };
    let r;
    try { r = scoreMoves(moves); } catch { return { error: 'bad_moves' }; }
    if (r.total > MAX_SCORE || r.filled !== CATEGORIES.length) return { error: 'bad_moves' };
    this.sql.exec('UPDATE tickets SET used=1 WHERE token=?', token);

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

  top(which) {
    const rows = this.sql.exec('SELECT name, score, ts FROM scores ORDER BY score DESC, ts ASC LIMIT ?', TOP_N).toArray();
    const { endAt } = rule(which);
    return { rows, closed: !!endAt && Date.now() >= endAt, endAt };
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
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
      if (req.method === 'POST' && (url.pathname === '/api/start' || url.pathname === '/api/submit')) {
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name);
        if (!name) return json({ error: 'bad_name' }, 400);
        if (url.pathname === '/api/start') return json(await board.start(name, which));
        if (typeof body.token !== 'string') return json({ error: 'bad_ticket' }, 400);
        const r = await board.submit(body.token, name, body.moves);
        return json(r, r.error ? 400 : 200);
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'server', message: String(e?.message || e) }, 500);
    }
  },
};
