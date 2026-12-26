// 시험용 대역: D1은 node:sqlite, KV는 Map으로 흉내 낸다. 실제 워커 코드를 그대로 부른다.
import { DatabaseSync } from 'node:sqlite';
import worker from '../../src/worker.js';

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.db, this.sql, args); }
  async first(col) {
    const row = this.db.prepare(this.sql).get(...this.args);
    if (!row) return null;
    return col ? row[col] : { ...row };
  }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args).map((r) => ({ ...r })) }; }
  async run() { return this.runNow(); }
  runNow() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}
class D1 {
  constructor() { this.db = new DatabaseSync(':memory:'); }
  prepare(sql) { return new Stmt(this.db, sql); }
  // 실제 D1처럼 한 묶음으로 실행한다: 중간에 실패하면 앞의 것도 모두 없던 일이 된다.
  async batch(stmts) {
    this.db.exec('SAVEPOINT batch');
    try {
      const out = [];
      for (const s of stmts) out.push(s.runNow());
      this.db.exec('RELEASE batch');
      return out;
    } catch (e) { this.db.exec('ROLLBACK TO batch'); this.db.exec('RELEASE batch'); throw e; }
  }
  async exec(sql) { this.db.exec(sql); return {}; }
  reopen() { return Object.assign(Object.create(D1.prototype), { db: this.db }); } // 같은 자료를 새 워커가 여는 상황
}
class KV {
  constructor() { this.map = new Map(); this.puts = []; }
  async put(key, value, opts = {}) { this.map.set(key, value); this.puts.push({ key, opts }); }
  async get(key, opt) {
    if (!this.map.has(key)) return null;
    const v = this.map.get(key);
    const type = typeof opt === 'string' ? opt : opt?.type;
    if (type === 'arrayBuffer') return v instanceof ArrayBuffer ? v : new Uint8Array(v).buffer;
    return v;
  }
  async delete(key) { this.map.delete(key); }
}

export function makeEnv() {
  return {
    DB: new D1(),
    PHOTOS: new KV(),
    ASSETS: { fetch: async () => new Response('<!doctype html><title>asset</title>', { headers: { 'Content-Type': 'text/html' } }) },
    __waits: [],
  };
}

// worker.fetch를 직접 부른다. now를 주면 그 시각으로 동작한다(시험 전용 시계).
export async function call(env, method, path, { body, cookie, headers = {}, now, raw } = {}) {
  const h = { Origin: 'https://test.local', ...headers };
  if (cookie) h.Cookie = cookie;
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
  if (now) env.__now = now instanceof Date ? now.toISOString() : now;
  const req = new Request('https://test.local' + path, { method, headers: h, body: payload });
  const res = await worker.fetch(req, env, { waitUntil: (p) => env.__waits.push(p) });
  await Promise.all(env.__waits.splice(0));
  return res;
}

// 응답의 Set-Cookie에서 "이름=값"만 꺼낸다.
export function cookieOf(res) { return (res.headers.get('Set-Cookie') || '').split(';')[0]; }

// 아래 두 도우미는 실제 API로 부모 설치와 아이 가입을 해 두고 쿠키("이름=값")를 돌려준다.
export async function setupParent(env, password = 'parent-pass-1') {
  await call(env, 'GET', '/api/health');
  const code = await env.DB.prepare("SELECT value FROM settings WHERE key = 'setup_code'").first('value');
  const res = await call(env, 'POST', '/api/parent/setup', { body: { setupCode: code, password } });
  if (res.status !== 200) throw new Error('setupParent failed: ' + res.status);
  return cookieOf(res);
}

export async function signupKid(env, { loginId = 'garam', name = '가람', password = 'pw12' } = {}) {
  await call(env, 'GET', '/api/health');
  const code = await env.DB.prepare("SELECT value FROM settings WHERE key = 'family_code'").first('value');
  const res = await call(env, 'POST', '/api/kid/signup', { body: { loginId, password, name, familyCode: code } });
  if (res.status !== 200) throw new Error('signupKid failed: ' + res.status);
  return cookieOf(res);
}

export async function kidIdOf(env, loginId) {
  return env.DB.prepare('SELECT id FROM kids WHERE login_id = ?').bind(loginId).first('id');
}

// 과제 한 줄을 데이터베이스에 바로 넣는다(부모 화면 없이 시험할 때). 넣은 과제의 번호를 돌려준다.
let taskSort = 0;
export async function addTask(env, kidId, fields = {}) {
  const t = {
    kind: 'plain', title: '과제', subject: '', weekdays: '1,2,3,4,5,6,7', proof: 'check', unit: null,
    base_start: null, per_day: null, last_no: null, course_id: null, base_set_at: '2026-12-01T00:00:00.000Z',
    active: 1, sort: ++taskSort, ...fields,
  };
  const r = await env.DB.prepare(
    `INSERT INTO tasks (kid_id, kind, title, subject, weekdays, proof, unit, base_start, per_day, last_no, course_id, base_set_at, active, sort, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(kidId, t.kind, t.title, t.subject, t.weekdays, t.proof, t.unit, t.base_start, t.per_day, t.last_no, t.course_id,
    t.base_set_at, t.active, t.sort, t.base_set_at).run();
  return r.meta.last_row_id;
}
