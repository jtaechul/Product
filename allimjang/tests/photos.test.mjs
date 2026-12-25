import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, signupKid, setupParent, addTask, kidIdOf } from './helpers/env.mjs';

const MON = new Date('2026-12-28T01:00:00Z');
const D1 = '2026-12-28';
const DAY = 86400000;
const jpeg = (size = 2000) => { const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
const png = () => { const b = new Uint8Array(100); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };
const webp = () => { const b = new Uint8Array(100); b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]); return b; };

async function setup({ proof = 'photo', loginId = 'garam', name = '가람', env = makeEnv() } = {}) {
  const cookie = await signupKid(env, { loginId, name });
  const kidId = await kidIdOf(env, loginId);
  await addTask(env, kidId, { title: '수학 문제집', proof });
  const today = async (now = MON) => (await call(env, 'GET', '/api/kid/today', { cookie, now })).json();
  const [item] = (await today()).items;
  const upload = (bytes, { type = 'image/jpeg', date = D1, now = MON, id = item.id, as = cookie } = {}) =>
    call(env, 'POST', `/api/kid/items/${id}/photo?date=${date}`, { cookie: as, raw: bytes, headers: { 'Content-Type': type }, now });
  return { env, cookie, kidId, item, today, upload };
}

test('사진을 올리면 도장이 찍히고 7일 뒤 지워지도록 저장된다', async () => {
  const { env, upload, today } = await setup();
  const r = await upload(jpeg());
  assert.equal(r.status, 200);
  const it = (await today()).items[0];
  assert.equal(it.done, true); assert.equal(it.hasPhoto, true);
  assert.equal(env.PHOTOS.puts.length, 1);
  assert.equal(env.PHOTOS.puts[0].opts.expirationTtl, 604800);
  assert.match(env.PHOTOS.puts[0].key, /^p\/[A-Za-z0-9_-]{32,}$/);
  const row = await env.DB.prepare('SELECT photo_until FROM day_items').first();
  assert.equal(row.photo_until, new Date(MON.getTime() + 7 * DAY).toISOString());
});

test('사진 주소나 저장 키는 아이 화면 응답에 나오지 않는다', async () => {
  const { env, upload, today } = await setup();
  const r = await upload(jpeg());
  const text = JSON.stringify(await r.json()) + JSON.stringify(await today());
  assert.ok(!text.includes(env.PHOTOS.puts[0].key));
});

test('PNG와 WebP도 받는다', async () => {
  for (const [bytes, type] of [[png(), 'image/png'], [webp(), 'image/webp']]) {
    const { upload, env, cookie, item } = await setup();
    assert.equal((await upload(bytes, { type })).status, 200);
    const got = await call(env, 'GET', `/api/photo/${item.id}`, { cookie });
    assert.equal(got.headers.get('Content-Type'), type);
  }
});

test('사진이 아닌 파일과 1.5MB를 넘는 파일은 거절하고 도장도 찍지 않는다', async () => {
  const { env, upload, today } = await setup();
  const cases = [new TextEncoder().encode('<html><script>alert(1)</script></html>'), jpeg(1500001), new Uint8Array(0), new Uint8Array([0xff, 0xd8])];
  for (const bytes of cases) {
    const r = await upload(bytes);
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error.code, 'PHOTO_REJECTED');
  }
  assert.equal((await today()).items[0].done, false);
  assert.equal(env.PHOTOS.puts.length, 0);
});

test('사진은 본인과 부모만 볼 수 있다', async () => {
  const a = await setup();
  const b = await setup({ loginId: 'narae', name: '나래', env: a.env });
  const parent = await setupParent(a.env);
  await a.upload(jpeg());
  const mine = await call(a.env, 'GET', `/api/photo/${a.item.id}`, { cookie: a.cookie });
  assert.equal(mine.status, 200);
  assert.equal(mine.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(mine.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(mine.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal((await mine.arrayBuffer()).byteLength, 2000);
  assert.equal((await call(a.env, 'GET', `/api/photo/${a.item.id}`, { cookie: parent })).status, 200);
  assert.equal((await call(a.env, 'GET', `/api/photo/${a.item.id}`, { cookie: b.cookie })).status, 404);
  assert.equal((await call(a.env, 'GET', `/api/photo/${a.item.id}`)).status, 401);
});

test('보관 기간이 지났거나 저장소에서 사라진 사진은 410이다', async () => {
  const { env, upload, cookie, item } = await setup();
  await upload(jpeg());
  const late = await call(env, 'GET', `/api/photo/${item.id}`, { cookie, now: new Date(MON.getTime() + 7 * DAY + 1000) });
  assert.equal(late.status, 410);
  assert.equal((await late.json()).error.code, 'PHOTO_EXPIRED');
  env.PHOTOS.map.clear();
  const gone = await call(env, 'GET', `/api/photo/${item.id}`, { cookie, now: MON });
  assert.equal(gone.status, 410);
});

test('도장을 취소하면 사진도 저장소에서 지워진다', async () => {
  const { env, upload, cookie, item } = await setup();
  await upload(jpeg());
  assert.equal(env.PHOTOS.map.size, 1);
  await call(env, 'POST', `/api/kid/items/${item.id}/undo`, { cookie, body: { date: D1 }, now: MON });
  assert.equal(env.PHOTOS.map.size, 0);
  assert.equal((await call(env, 'GET', `/api/photo/${item.id}`, { cookie })).status, 404);
});

test('사진 인증 과제는 사진 없이 도장을 찍을 수 없다', async () => {
  const { env, cookie, item } = await setup();
  const r = await call(env, 'POST', `/api/kid/items/${item.id}/done`, { cookie, body: { date: D1 }, now: MON });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error.code, 'PROOF_REQUIRED');
});

test('다른 아이의 항목, 어제 날짜, 사진 과제가 아닌 항목에는 올릴 수 없고 저장도 되지 않는다', async () => {
  const a = await setup();
  const b = await setup({ loginId: 'narae', name: '나래', env: a.env });
  assert.equal((await a.upload(jpeg(), { as: b.cookie })).status, 404);
  const stale = await a.upload(jpeg(), { now: new Date(MON.getTime() + DAY) });
  assert.equal((await stale.json()).error.code, 'DAY_CHANGED');
  const c = await setup({ proof: 'check' });
  assert.equal((await c.upload(jpeg())).status, 400);
  assert.equal(a.env.PHOTOS.puts.length, 0);
  assert.equal(c.env.PHOTOS.puts.length, 0);
});

test('이미 도장이 찍힌 항목에 다시 올려도 사진은 하나만 남는다', async () => {
  const { env, upload } = await setup();
  await upload(jpeg());
  const again = await upload(jpeg(3000));
  assert.equal(again.status, 200);
  assert.equal(env.PHOTOS.map.size, 1);
});

test('로그인하지 않으면 올릴 수 없다', async () => {
  const { upload } = await setup();
  assert.equal((await upload(jpeg(), { as: '' })).status, 401);
});

test('크기를 알리지 않고 보내는 큰 파일은 끝까지 받지 않고 거절한다', async () => {
  const { env, cookie, item, today } = await setup();
  const { default: worker } = await import('../src/worker.js');
  let pulled = 0;
  const chunk = new Uint8Array(512 * 1024); // 512KB 조각 8개 = 4MB
  const body = new ReadableStream({
    pull(c) {
      pulled += 1;
      if (pulled === 1) { const first = chunk.slice(); first.set([0xff, 0xd8, 0xff, 0xe0]); c.enqueue(first); } else c.enqueue(chunk);
      if (pulled >= 8) c.close();
    },
  }, { highWaterMark: 0 });
  env.__now = MON.toISOString();
  const req = new Request(`https://test.local/api/kid/items/${item.id}/photo?date=${D1}`, {
    method: 'POST', headers: { Origin: 'https://test.local', Cookie: cookie, 'Content-Type': 'image/jpeg' }, body, duplex: 'half',
  });
  assert.equal(req.headers.get('Content-Length'), null);
  const res = await worker.fetch(req, env, { waitUntil() {} });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'PHOTO_REJECTED');
  assert.ok(pulled < 8, `조각 ${pulled}개를 받았다`);
  assert.equal((await today()).items[0].done, false);
  assert.equal(env.PHOTOS.puts.length, 0);
});
