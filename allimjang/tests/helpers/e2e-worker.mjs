// 화면 확인 때만 쓰는 입구: 앱에 "자료 고치기"와 "나간 메일 보기"를 더하고, 구글에는 연결하지 않게 가짜 메일 서버를 끼운다.
// 배포본(wrangler.toml 의 main)은 src/worker.js 라서 이 파일이 들어가지 않는다.
// 데이터베이스 파일에 밖에서 바로 쓰면 앱의 요청과 겹칠 때 잠겨서 앱이 500을 낸다. 그래서 쓰기는 앱과 같은 연결로 보낸다.
import app from '../../src/worker.js';
import { fakeGmail } from './smtp.mjs';

const gmail = fakeGmail();

export default {
  ...app,
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/__e2e/mails') return Response.json(gmail.sent);
    if (pathname !== '/__e2e/write') return app.fetch(request, { ...env, __connect: gmail }, ctx);
    await env.DB.batch((await request.json()).map((s) => env.DB.prepare(s)));
    return new Response('ok');
  },
};
