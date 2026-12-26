import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call } from './helpers/env.mjs';
import { readJson } from '../src/http.js';

test('모든 응답에 보호 머리말이 붙는다', async () => {
  const r = await call(makeEnv(), 'GET', '/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(r.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(r.headers.get('Content-Security-Policy'), /default-src 'self'/);
  assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.match(r.headers.get('Content-Security-Policy'), /connect-src 'self' https:\/\/primary\.ebs\.co\.kr;/); // EBS가 열리는지 미리 확인하는 곳 하나만 더 연다
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('화면 파일에도 보호 머리말이 붙는다', async () => {
  const r = await call(makeEnv(), 'GET', '/');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
  assert.match(r.headers.get('Content-Security-Policy'), /script-src 'self'/);
});

test('다른 사이트에서 온 변경 요청은 거절한다', async () => {
  const r = await call(makeEnv(), 'POST', '/api/kid/logout', { headers: { Origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error.code, 'BAD_ORIGIN');
});

test('없는 API는 404이고 오류에는 code와 message만 있다', async () => {
  const r = await call(makeEnv(), 'GET', '/api/nope');
  assert.equal(r.status, 404);
  assert.deepEqual(Object.keys((await r.json()).error).sort(), ['code', 'message']);
});

test('JSON이 아닌 본문과 너무 큰 본문은 BAD_REQUEST로 거절한다', async () => {
  const mk = (body, type = 'application/json') => new Request('https://test.local/api/x', { method: 'POST', headers: { 'Content-Type': type }, body });
  assert.deepEqual(await readJson(mk('{"a":1}')), { a: 1 });
  for (const req of [mk('not json'), mk('[1,2]'), mk('{"a":1}', 'text/plain'), mk(JSON.stringify({ pad: 'x'.repeat(20000) }))]) {
    const thrown = await readJson(req).then(() => null, (e) => e);
    assert.ok(thrown instanceof Response);
    assert.equal(thrown.status, 400);
    assert.equal((await thrown.json()).error.code, 'BAD_REQUEST');
  }
});
