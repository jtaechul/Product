// 화면 확인 때만 쓰는 입구: 앱에 "자료 고치기" 요청 하나를 더한다. 배포본(wrangler.toml 의 main)은 src/worker.js 라서 이 파일이 들어가지 않는다.
// 데이터베이스 파일에 밖에서 바로 쓰면 앱의 요청과 겹칠 때 잠겨서 앱이 500을 낸다. 그래서 쓰기는 앱과 같은 연결로 보낸다.
import app from '../../src/worker.js';

export default {
  ...app,
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== '/__e2e/write') return app.fetch(request, env, ctx);
    await env.DB.batch((await request.json()).map((s) => env.DB.prepare(s)));
    return new Response('ok');
  },
};
