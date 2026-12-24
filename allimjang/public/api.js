// 서버와 주고받는 창구. 실패하면 code와 message가 든 ApiError를 던진다.

export class ApiError extends Error {
  constructor(code, message, status) { super(message); this.code = code; this.status = status; }
}

async function send(path, init) {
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
