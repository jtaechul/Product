// EBS 문 확인: 강의를 열기 전에 이 기기에서 EBS가 열리는지 미리 본다.
// 막힌 접속으로 강의를 열면 하얀 화면에 "Forbidden"만 나오는데, 그 화면을 아이에게 보이지 않으려는 것이다.

const WAIT_MS = 4000;

async function ask(url, init, { fetcher = fetch, wait = WAIT_MS } = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  try { return await fetcher(url, { cache: 'no-store', credentials: 'omit', ...init, signal: stop.signal }); } finally { clearTimeout(timer); }
}

// EBS가 이 기기에 답하는지: open(연다) · shut(막는다) · unknown(연결이 안 되거나 너무 늦어서 모른다)
// EBS의 강좌 화면에는 다른 사이트가 읽어도 된다는 머리말이 붙어 있고, 막는 화면(403)에는 없다. 그래서 막혔으면 첫 번째 물음은 실패하고,
// 답을 읽지 않겠다는 두 번째 물음(no-cors)은 성공한다. 둘 다 실패하면 막힌 것이 아니라 연결이 안 되는 것이다.
export async function knock(link, options) {
  const head = { method: 'HEAD', referrerPolicy: 'no-referrer' };
  try {
    return (await ask(link, { ...head, mode: 'cors' }, options)).ok ? 'open' : 'shut';
  } catch (e) {
    if (e && e.name === 'AbortError') return 'unknown';
  }
  try { await ask(link, { ...head, mode: 'no-cors' }, options); return 'shut'; } catch { return 'unknown'; }
}

// 이 기기가 접속 주소를 숨기고 있는지(아이폰의 비공개 릴레이). 인터넷이 끊겨 우리 서버에도 닿지 않으면 null.
export async function hidesAddress(options) {
  let res;
  try { res = await ask('/api/net', {}, options); } catch { return null; }
  try { return (await res.json()).hidden === true; } catch { return false; }
}

// 문 상태와 EBS의 답을 함께 돌려준다.
//   relay   비공개 릴레이가 켜져 있다. 접속할 때마다 주소가 바뀌어, 지금 열려도 강의를 열 때는 막힐 수 있다.
//   shut    EBS가 이 접속을 막고 있다.
//   offline 인터넷이 끊겼다.
//   open    열 수 있다. EBS의 답만 모를 때도 막지 않고 열어 보게 한다.
export async function checkDoor(link, options) {
  const [hidden, ebs] = await Promise.all([hidesAddress(options), knock(link, options)]);
  if (hidden) return { door: 'relay', ebs };
  if (ebs === 'shut') return { door: 'shut', ebs };
  return { door: hidden === null && ebs === 'unknown' ? 'offline' : 'open', ebs };
}

const FRESH_MS = 60000; // 열려 있던 문은 이 시간 동안 다시 묻지 않는다
const AGAIN_MS = { relay: 8000, shut: 20000, offline: 5000 }; // 막혀 있는 동안 저절로 다시 확인하는 사이
const MANY = 30; // 이만큼 확인해도 그대로면 확인하는 사이를 여섯 배로 늘린다
const PRESSED_MS = 600; // 손으로 다시 확인할 때, 눌린 것이 눈에 보이도록 기다리는 가장 짧은 시간
const STILL = {
  relay: '아직 켜져 있어요. 껐다면 이 앱을 완전히 닫았다가 다시 열어 주세요.',
  shut: '아직 닫혀 있어요. 조금만 더 기다려 봐요.',
  offline: '아직 연결되지 않았어요.',
};

// 문지기: 문 상태를 들고 있다가, 막혀 있는 동안 저절로 다시 확인하고, 바뀌면 onChange 로 알린다(손으로 누른 확인의 답이면 참을 넘긴다).
//   kind  마지막으로 확인한 상태(checkDoor). 확인하는 중이면 null.
//   busy  손으로 누른 다시 확인하기의 답을 기다리는 중. note 는 다시 확인했는데 그대로일 때의 한마디. cheer 는 막혔다가 방금 열린 것.
// tell 은 EBS의 답이 바뀔 때마다 한 번 부른다(횟수를 세는 곳). awake 가 거짓이면 저절로 확인하지 않는다. 돌아왔을 때 look 을 부른다.
export function doorkeeper({ onChange, tell, awake = () => true, options }) {
  const door = { kind: null, busy: false, note: '', cheer: false, look, retry };
  let link = null; let at = 0; let turn = 0; let timer = null; let tries = 0; let told = null;

  async function check(pressed) {
    const mine = ++turn;
    clearTimeout(timer);
    const [{ door: kind, ebs }] = await Promise.all([checkDoor(link, options), pressed ? new Promise((done) => { setTimeout(done, PRESSED_MS); }) : null]);
    if (mine !== turn) return; // 그 사이에 새로 확인을 시작했다
    const was = door.kind;
    const changed = door.busy || kind !== was;
    at = Date.now();
    door.kind = kind;
    door.busy = false;
    door.cheer = kind === 'open' && was !== null && was !== 'open';
    if (pressed && kind !== 'open') door.note = STILL[kind];
    else if (kind !== was) door.note = '';
    if (ebs !== told) { told = ebs; tell(ebs); }
    if (kind !== 'open') {
      tries += 1;
      timer = setTimeout(() => { if (awake()) check(false); }, AGAIN_MS[kind] * (tries > MANY ? 6 : 1));
    }
    if (changed) onChange(pressed);
  }

  // 강의 화면을 펴거나 그 화면으로 돌아왔을 때 부른다. 부른 쪽이 곧바로 화면을 그린다(답이 오면 onChange).
  function look(next) {
    const was = door.kind;
    if (was === 'open' && next === link && Date.now() - at < FRESH_MS) return;
    if (was === 'open' || next !== link) told = null;
    if (was === 'open') door.kind = null; // 새로 확인할 때까지는 열린 것으로 보지 않는다
    link = next;
    tries = 0;
    door.note = '';
    door.cheer = false;
    check(false);
  }

  function retry() {
    door.busy = true;
    door.note = '';
    door.cheer = false;
    onChange(false);
    check(true);
  }
  return door;
}
