// 인증 사진: 올리기(아이)와 보기(본인·부모). 사진은 KV에 7일 동안만 보관한다.
import { json, fail } from './http.js';
import { whoIs } from './auth.js';
import { checkItem, stamp, publicItem } from './days.js';
import { badInput, loginRequired, notFound } from './rules.js';
import { familyClosed } from './access.js';

export const PHOTO_MAX_BYTES = 1500000;
export const PHOTO_TTL_SECONDS = 7 * 24 * 60 * 60;

const rejected = () => fail(400, 'PHOTO_REJECTED', '사진을 다시 골라 주세요');

// 파일 앞부분의 바이트로 사진 형식을 알아낸다(보낸 쪽이 적은 형식 이름은 믿지 않는다).
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
    && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

function randomKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return 'p/' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

// 본문을 한도까지만 읽는다. 한도를 넘으면 더 받지 않고 null 을 돌려준다(크기를 알리지 않고 보내는 큰 파일 대비).
async function readUpTo(request, max) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

// 아이가 사진을 올리면 저장하고 그 항목에 도장을 찍는다.
export async function uploadPhoto(request, env, now, kid, itemId, today) {
  const item = await checkItem(env, { itemId, kidId: kid.id, by: 'kid', today });
  if (item.proof !== 'photo') return badInput('사진으로 인증하는 과제가 아니에요');
  if (Number(request.headers.get('Content-Length') || 0) > PHOTO_MAX_BYTES) return rejected();
  const bytes = await readUpTo(request, PHOTO_MAX_BYTES);
  if (!bytes || bytes.length === 0 || !sniffImage(bytes)) return rejected();
  if (item.done_at) return json({ item: publicItem(item) }); // 이미 찍힌 항목: 새 사진은 버린다

  const key = randomKey();
  await env.PHOTOS.put(key, bytes, { expirationTtl: PHOTO_TTL_SECONDS });
  const until = new Date(now.getTime() + PHOTO_TTL_SECONDS * 1000).toISOString();
  const result = await stamp(env, { itemId, kidId: kid.id, by: 'kid', photoKey: key, photoUntil: until, today }, now);
  if (result.already) await env.PHOTOS.delete(key); // 그 사이 다른 기기가 먼저 찍었다
  return json({ item: publicItem(result.item) });
}

// 사진 보기: 그 아이 본인이나 같은 가정의 부모만. 다른 아이와 다른 가정에는 "없음"으로 답한다.
export async function servePhoto(request, env, now, itemId) {
  const usable = (who) => (who && who.family.status === 'active' && !who.mustChange ? who : null);
  const parent = await whoIs(env, request, 'parent', now);
  const kid = await whoIs(env, request, 'kid', now);
  if (!parent && !kid) return loginRequired();
  if (!usable(parent) && !usable(kid)) return familyClosed();
  const item = await env.DB.prepare('SELECT family_id, kid_id, photo_key, photo_until FROM day_items WHERE id = ?').bind(itemId).first();
  const mine = !!item && ((usable(parent) && item.family_id === parent.familyId)
    || (usable(kid) && item.family_id === kid.familyId && item.kid_id === kid.kidId));
  if (!mine || !item.photo_key) return notFound();
  const expired = () => fail(410, 'PHOTO_EXPIRED', '보관 기간이 지나 지워졌어요');
  if (!item.photo_until || item.photo_until <= now.toISOString()) return expired();
  const data = await env.PHOTOS.get(item.photo_key, 'arrayBuffer');
  if (!data) return expired();
  const type = sniffImage(new Uint8Array(data));
  if (!type) return expired();
  return new Response(data, {
    headers: { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' },
  });
}
