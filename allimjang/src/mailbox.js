// 메일을 내보내는 관리자의 지메일. 암호는 잠가서 데이터베이스에 두고, 여는 열쇠는 사진과 같은 다른 저장소(KV)에 둔다.
// 둘 중 하나만 새어 나가서는 암호를 알 수 없다. 암호는 어떤 응답에도 넣지 않는다.
import { deleteSetting, getSettings, setSetting } from './db.js';

const AES = 'AES-GCM';
const IV_BYTES = 12;
const keyName = (id) => `mail-key/${id}`;
const toText = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const importKey = (raw) => crypto.subtle.importKey('raw', raw, AES, false, ['encrypt', 'decrypt']);

const dropKey = async (env, sealed) => { if (sealed) await env.PHOTOS.delete(keyName(sealed.split('.')[0])); };

export async function saveMailbox(env, { user, pass }) {
  const old = (await getSettings(env)).mail_pass;
  // 열쇠 이름을 매번 새로 지어야 다른 지역에서도 옛 열쇠가 아니라 새 열쇠를 바로 읽는다(KV는 같은 이름의 새 값을 늦게 알린다).
  const id = crypto.randomUUID();
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: AES, iv }, await importKey(raw), new TextEncoder().encode(pass)));
  await env.PHOTOS.put(keyName(id), toText(raw));
  await setSetting(env, 'admin_mail', user);
  await setSetting(env, 'mail_pass', `${id}.${toText([...iv, ...locked])}`);
  await deleteSetting(env, 'mail_broken');
  await dropKey(env, old);
}

// 연결되어 있지 않거나 열 수 없으면 null. broken 은 구글이 이 암호를 마지막으로 거절한 날(없으면 빈 글자).
export async function openMailbox(env, settings) {
  const { admin_mail: user, mail_pass: sealed, mail_broken: broken = '' } = settings;
  if (!user || !sealed) return null;
  try {
    const [id, text] = sealed.split('.');
    const raw = await env.PHOTOS.get(keyName(id));
    if (!raw) return null;
    const bytes = toBytes(text);
    const pass = await crypto.subtle.decrypt({ name: AES, iv: bytes.slice(0, IV_BYTES) }, await importKey(toBytes(raw)), bytes.slice(IV_BYTES));
    return { user, pass: new TextDecoder().decode(pass), broken };
  } catch { return null; }
}

export async function forgetMailbox(env) {
  const { mail_pass: sealed } = await getSettings(env);
  await deleteSetting(env, 'mail_pass');
  await deleteSetting(env, 'mail_broken');
  await dropKey(env, sealed);
}
