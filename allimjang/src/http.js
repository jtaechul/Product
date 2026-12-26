// 응답 도우미와 브라우저 보호 머리말.

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' blob: data:",
  "connect-src 'self' https://primary.ebs.co.kr", // EBS가 이 기기에서 열리는지 미리 확인한다(public/door.js)
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}

export function fail(status, code, message) {
  return json({ error: { code, message } }, status);
}

// 보호 머리말을 덧붙인 새 응답을 돌려준다. api가 참이면 저장 금지도 붙인다.
export function secure(response, api = false) {
  const r = new Response(response.body, response);
  r.headers.set('Content-Security-Policy', CSP);
  r.headers.set('X-Frame-Options', 'DENY');
  r.headers.set('X-Content-Type-Options', 'nosniff');
  r.headers.set('Referrer-Policy', 'no-referrer');
  r.headers.set('X-Robots-Tag', 'noindex, nofollow');
  r.headers.set('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  if (api && !r.headers.has('Cache-Control')) r.headers.set('Cache-Control', 'no-store');
  return r;
}

// 기록을 바꾸는 요청이 이 앱의 화면에서 왔는지 확인한다(CSRF 방지).
export function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  return !!origin && origin === new URL(request.url).origin;
}

export function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || '0.0.0.0';
}

// JSON 객체 본문을 읽는다. 형식이 틀리거나 크면 400 응답을 throw 한다.
export async function readJson(request, maxBytes = 10000) {
  const bad = () => fail(400, 'BAD_REQUEST', '요청 내용을 읽을 수 없어요');
  if (!(request.headers.get('Content-Type') || '').includes('application/json')) throw bad();
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw bad();
  let data;
  try { data = JSON.parse(text); } catch { throw bad(); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw bad();
  return data;
}

// 응답을 늦추지 않도록 뒤에서 하는 일(메일 보내기). 실패해도 응답에는 영향을 주지 않는다.
export function later(ctx, work) {
  const safe = work().catch((e) => console.error('allimjang later', e && e.message));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(safe);
  return safe;
}
