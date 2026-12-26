// 서버와 주고받는 창구. 실패하면 code와 message가 든 ApiError를 던진다.

export class ApiError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

// 비밀번호를 확인하거나 바꾸는 요청은 계산이 무거워, 서버가 드물게 처리 시간 한도를 넘겨 답을 못 줄 때가 있다.
// 그때는 잠깐 쉬고 한 번만 다시 보낸다(서버가 오류 내용을 적어 답한 경우는 다시 보내지 않는다).
const HEAVY = /\/(login|signup|setup|apply|join|password|owner-password)$/;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function send(path, init, retry = HEAVY.test(path)) {
  let res;
  try {
    res = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    throw new ApiError('OFFLINE', '연결이 안 돼요. 잠시 후 다시 눌러 주세요', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* JSON이 아닌 응답 */ }
  if (!res.ok) {
    const err = data && data.error;
    if (!err && res.status >= 500 && HEAVY.test(path)) {
      if (retry) { await pause(700); return send(path, init, false); }
      throw new ApiError('SERVER_BUSY', '서버가 잠깐 바빠요. 잠시 후 다시 눌러 주세요', res.status);
    }
    throw new ApiError(err ? err.code : 'SERVER_ERROR', err ? err.message : '잠시 후 다시 해 주세요', res.status);
  }
  return data;
}

export function api(method, path, body) {
  const init = { method };
  if (body !== undefined) { init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(body); }
  return send(path, init);
}

// 사진처럼 바이트 그대로 올릴 때
export function upload(path, blob) {
  return send(path, { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg' }, body: blob });
}
