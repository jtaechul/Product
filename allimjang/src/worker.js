// 방학 알림장 워커: 화면 파일과 /api/* 를 함께 제공한다.
import { json, fail, secure, sameOrigin } from './http.js';
import { setSetting } from './db.js';
import { ensureSchema } from './schema.js';
import { handleKid } from './routes/kid.js';
import { handleParent } from './routes/parent.js';
import { handleAdmin } from './routes/admin.js';
import { runSchedule } from './cron.js';
import { hidesAddress } from './door.js';

async function route(request, env, ctx, url, now) {
  if (url.pathname === '/api/health') return json({ ok: true });
  if (url.pathname === '/api/net') return json({ hidden: hidesAddress(request) });
  let res = null;
  if (url.pathname.startsWith('/api/kid/') || url.pathname.startsWith('/api/photo/')) res = await handleKid(request, env, url, now, ctx);
  else if (url.pathname.startsWith('/api/parent/')) res = await handleParent(request, env, url, now, ctx);
  else if (url.pathname.startsWith('/api/admin/')) res = await handleAdmin(request, env, url, now);
  return res || fail(404, 'NOT_FOUND', '찾을 수 없어요');
}

export default {
  async fetch(request, env, ctx) {
    const now = env.__now ? new Date(env.__now) : new Date(); // __now는 시험에서만 넣는다
    const url = new URL(request.url);
    const api = url.pathname.startsWith('/api/');
    try {
      if (!api) return secure(await env.ASSETS.fetch(request));
      if (request.method !== 'GET' && request.method !== 'HEAD' && !sameOrigin(request)) {
        return secure(fail(403, 'BAD_ORIGIN', '이 화면에서 보낸 요청이 아니에요'), true);
      }
      await ensureSchema(env);
      return secure(await route(request, env, ctx, url, now), true);
    } catch (e) {
      if (e instanceof Response) return secure(e, api);
      console.error('allimjang error', e && e.message);
      return secure(fail(500, 'SERVER_ERROR', '잠시 후 다시 해 주세요'), api);
    }
  },
  // 10분마다(wrangler.toml 의 crons). 실패해도 다음 차례에 다시 돈다.
  async scheduled(event, env, ctx) {
    const now = new Date(event.scheduledTime);
    ctx.waitUntil((async () => {
      try {
        await ensureSchema(env);
        await runSchedule(env, now);
        await setSetting(env, 'cron_last_run', now.toISOString());
      } catch (e) {
        console.error('allimjang cron error', e && e.message);
      }
    })());
  },
};
