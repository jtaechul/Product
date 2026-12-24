// 비밀번호 해시, 로그인 세션, 로그인 시도 제한, 접속 기록.

const ITERATIONS = 100000;
const DAY_MS = 86400000;
const KID_DAYS = 90; // 아이 세션: 쓰는 동안 계속 이어진다
const KID_RENEW_BELOW_DAYS = 60;
const PARENT_DAYS = 30; // 부모 세션: 30일 뒤 다시 로그인
const KID_COOKIE_DAYS = 400; // 쿠키 자체는 길게 두고, 실제 만료는 서버가 정한다
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILS_PER_ACCOUNT = 5;
const MAX_FAILS_PER_NETWORK = 20;
const KEEP_EVENTS_DAYS = 30;

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const b64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await derive(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password, stored) {
  try {
    if (typeof password !== 'string' || !password || typeof stored !== 'string') return false;
    const [scheme, iter, salt, hash] = stored.split('$');
    const iterations = Number(iter);
    if (scheme !== 'pbkdf2' || !Number.isInteger(iterations) || iterations < 1 || iterations > ITERATIONS) return false;
    const want = unb64(hash);
    const got = await derive(password, unb64(salt), iterations);
    if (want.length !== got.length) return false;
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i]; // 끝까지 비교(걸린 시간으로 추측 못 하게)
    return diff === 0;
  } catch {
    return false;
  }
}

const cookieName = (role) => (role === 'parent' ? '__Host-parent' : '__Host-kid');
const COOKIE_FLAGS = 'Path=/; HttpOnly; Secure; SameSite=Lax';

async function sha256Hex(text) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function tokenFrom(request, role) {
  const name = cookieName(role);
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// 새 세션을 만들고 Set-Cookie 값을 돌려준다. 데이터베이스에는 토큰의 해시만 남긴다.
export async function openSession(env, { role, kidId = null }, now) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const days = role === 'parent' ? PARENT_DAYS : KID_DAYS;
  const expires = new Date(now.getTime() + days * DAY_MS).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now.toISOString()),
    env.DB.prepare('INSERT INTO sessions (token_hash, role, kid_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256Hex(token), role, kidId, expires, now.toISOString()),
  ]);
  const maxAge = (role === 'parent' ? PARENT_DAYS : KID_COOKIE_DAYS) * 86400;
  return `${cookieName(role)}=${token}; ${COOKIE_FLAGS}; Max-Age=${maxAge}`;
}

// 요청의 쿠키가 그 역할의 살아 있는 세션이면 { kidId } (부모는 {}), 아니면 null.
export async function whoIs(env, request, role, now) {
  const token = tokenFrom(request, role);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT role, kid_id, expires_at FROM sessions WHERE token_hash = ?').bind(hash).first();
  if (!row || row.role !== role || row.expires_at <= now.toISOString()) return null;
  if (role !== 'kid') return {};
  if (new Date(row.expires_at).getTime() - now.getTime() < KID_RENEW_BELOW_DAYS * DAY_MS) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(new Date(now.getTime() + KID_DAYS * DAY_MS).toISOString(), hash).run();
  }
  return { kidId: row.kid_id };
}

// 그 역할(아이는 그 아이)의 모든 세션을 닫는다. 비밀번호를 바꿨을 때 쓴다.
export async function closeSessions(env, { role, kidId = null }) {
  if (role === 'kid') await env.DB.prepare("DELETE FROM sessions WHERE role = 'kid' AND kid_id = ?").bind(kidId).run();
  else await env.DB.prepare("DELETE FROM sessions WHERE role = 'parent'").run();
}

// 지금 요청의 세션 하나만 닫는다(로그아웃).
export async function closeCurrent(env, request, role) {
  const token = tokenFrom(request, role);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ? AND role = ?').bind(await sha256Hex(token), role).run();
}

export function clearCookie(role) { return `${cookieName(role)}=; ${COOKIE_FLAGS}; Max-Age=0`; }

// 접속 주소는 앞부분만 남긴다(IPv4 세 마디, IPv6 네 마디).
export function ipPrefix(ip) {
  if (typeof ip !== 'string') return 'unknown';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip.split('.').slice(0, 3).join('.');
  if (ip.includes(':') && /^[0-9a-fA-F:.]+$/.test(ip)) return ip.split(':').slice(0, 4).join(':');
  return 'unknown';
}

export function deviceLabel(userAgent) {
  const ua = userAgent || '';
  if (/iPhone/.test(ua)) return '아이폰';
  if (/iPad/.test(ua)) return '아이패드';
  if (/Android/.test(ua)) return '안드로이드';
  if (/Windows/.test(ua)) return '윈도우 PC';
  if (/Macintosh|Mac OS X/.test(ua)) return '맥';
  if (/Linux/.test(ua)) return '리눅스';
  return '알 수 없음';
}

// 최근 10분 동안 같은 계정에서 5번, 또는 같은 접속지에서 20번 실패했으면 참.
export async function isBlocked(env, { kind, subject, ip }, now) {
  const since = new Date(now.getTime() - WINDOW_MS).toISOString();
  const row = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN kind = ? AND subject = ? THEN 1 ELSE 0 END), 0) AS by_account,
            COALESCE(SUM(CASE WHEN ip_prefix = ? THEN 1 ELSE 0 END), 0) AS by_network
       FROM auth_events WHERE ok = 0 AND at > ?`,
  ).bind(kind, subject, ipPrefix(ip), since).first();
  return row.by_account >= MAX_FAILS_PER_ACCOUNT || row.by_network >= MAX_FAILS_PER_NETWORK;
}

export async function logAttempt(env, { kind, subject, ip, device, ok }, now) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_events WHERE at < ?').bind(new Date(now.getTime() - KEEP_EVENTS_DAYS * DAY_MS).toISOString()),
    env.DB.prepare('INSERT INTO auth_events (at, kind, subject, ip_prefix, device, ok) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(now.toISOString(), kind, String(subject).slice(0, 40), ipPrefix(ip), String(device).slice(0, 40), ok ? 1 : 0),
  ]);
}
