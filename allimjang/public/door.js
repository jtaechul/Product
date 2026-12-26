// EBS 문 확인: 강의를 열기 전에 이 기기에서 EBS가 열리는지 미리 본다.
// 막힌 접속으로 강의를 열면 하얀 화면에 "Forbidden"만 나오는데, 그 화면을 아이에게 보이지 않으려는 것이다.

const WAIT_MS = 4000;

// 물음 하나를 보낸다. read 로 내용까지 읽는 일도 정한 시간 안에 끝나야 한다.
async function ask(url, init, { fetcher = fetch, wait = WAIT_MS } = {}, read = (res) => res) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  try { return await read(await fetcher(url, { cache: 'no-store', credentials: 'omit', ...init, signal: stop.signal })); } finally { clearTimeout(timer); }
}
// 답을 받지 못한 까닭: cut(연결이 안 된다) · late(너무 늦거나 알아볼 수 없는 답이라 모른다)
const missed = (e) => (e && e.name === 'TypeError' ? 'cut' : 'late');

// EBS가 이 기기에 답하는지: open(연다) · shut(막는다) · cut · late
// EBS의 강좌 화면에는 다른 사이트가 읽어도 된다는 머리말이 붙어 있고, 막는 화면(403)에는 없다. 그래서 막혔으면 읽겠다는 물음(cors)은 실패하고,
// 답을 읽지 않겠다는 물음(no-cors)은 성공한다. 연결이 잠깐 끊겨 처음 물음만 실패했을 수도 있으니, 막혔다고 보기 전에 한 번 더 묻는다.
export async function knock(link, options) {
  const head = { method: 'HEAD', referrerPolicy: 'no-referrer' };
  const read = async () => {
    try { return (await ask(link, { ...head, mode: 'cors' }, options)).ok ? 'open' : 'shut'; } catch (e) { return missed(e); }
  };
  const first = await read();
  if (first !== 'cut') return first;
  try { await ask(link, { ...head, mode: 'no-cors' }, options); } catch (e) { return missed(e); }
  const again = await read();
  return again === 'cut' ? 'shut' : again;
}

// 이 기기가 접속 주소를 숨기고 있는지(아이폰의 비공개 릴레이): true · false · cut · late
export async function hidesAddress(options) {
  try { return await ask('/api/net', {}, options, async (res) => (await res.json()).hidden === true); } catch (e) { return missed(e); }
}

// 문 상태(door)를 정하는 데 쓴 답(hidden, ebs)과 함께 돌려준다. ebs 는 open · shut · unknown.
//   relay   비공개 릴레이가 켜져 있다. 접속할 때마다 주소가 바뀌어, 지금 열려도 강의를 열 때는 막힐 수 있다.
//   shut    EBS가 이 접속을 막고 있다.
//   offline 인터넷이 끊겼다(우리 서버에도 EBS에도 닿지 않는다).
//   open    EBS가 열린다.
//   unknown EBS의 답을 받지 못해 알 수 없다.
export async function checkDoor(link, options) {
  const [hidden, answer] = await Promise.all([hidesAddress(options), knock(link, options)]);
  const ebs = answer === 'cut' || answer === 'late' ? 'unknown' : answer;
  const door = hidden === true ? 'relay' : hidden === 'cut' && answer === 'cut' ? 'offline' : ebs;
  return { door, hidden, ebs };
}

// 앞의 상태(was)와 이번 확인으로 지금 상태를 정한다. 막혀 있던 문은 풀렸다는 답을 받아야 풀린 것이고, 처음부터 모르면 막지 않고 열어 보게 한다.
function next(was, { door, hidden }) {
  if (was === 'relay' && door !== 'offline' && hidden !== false) return 'relay';
  if (door !== 'unknown') return door;
  return was === 'shut' ? 'shut' : 'open';
}

const FRESH_MS = 60000; // EBS가 열렸다고 답한 문은 이 시간 동안 다시 묻지 않는다
const AGAIN_MS = { relay: 8000, shut: 20000, offline: 5000 }; // 막혀 있는 동안 저절로 다시 확인하는 사이
const MANY = 30; // 이만큼 확인해도 그대로면 확인하는 사이를 여섯 배로 늘린다
const PRESSED_MS = 600; // 손으로 다시 확인할 때, 눌린 것이 눈에 보이도록 기다리는 가장 짧은 시간
const STILL = {
  relay: '아직 켜져 있어요. 껐다면 이 앱을 완전히 닫았다가 다시 열어 주세요.',
  shut: '아직 닫혀 있어요. 조금만 더 기다려 봐요.',
  offline: '아직 연결되지 않았어요.',
  unknown: '인터넷이 느려서 확인하지 못했어요. 조금 있다가 다시 눌러 봐요.',
};

// 문지기: 문 상태를 들고 있다가, 막혀 있는 동안 저절로 다시 확인하고, 바뀌면 onChange 로 알린다(손으로 누른 확인의 답이면 참을 넘긴다).
//   kind  마지막으로 확인한 상태(checkDoor). 확인하는 중이면 null.
//   busy  손으로 누른 다시 확인하기의 답을 기다리는 중. note 는 다시 확인했는데 그대로일 때의 한마디. cheer 는 막혔다가 방금 열린 것(EBS가 답했을 때만).
// tell 은 EBS의 답이 바뀔 때마다 한 번 부른다(횟수를 세는 곳). awake 가 거짓인 동안은 저절로 확인하지 않는다. 돌아왔을 때 look 을 부르면 바로 확인한다.
export function doorkeeper({ onChange, tell, awake = () => true, options }) {
  const door = { kind: null, busy: false, note: '', cheer: false, look, retry };
  let link = null; let at = 0; let turn = 0; let timer = null; let tries = 0; let told = null;

  async function check(pressed) {
    const mine = ++turn;
    clearTimeout(timer);
    const [found] = await Promise.all([checkDoor(link, options), pressed ? new Promise((done) => { setTimeout(done, PRESSED_MS); }) : null]);
    if (mine !== turn) return; // 그 사이에 새로 확인을 시작했다
    const was = door.kind;
    const kind = next(was, found);
    const changed = door.busy || kind !== was;
    at = found.ebs === 'open' ? Date.now() : 0;
    door.kind = kind;
    door.busy = false;
    door.cheer = kind === 'open' && found.ebs === 'open' && was !== null && was !== 'open';
    if (pressed && kind !== 'open') door.note = STILL[found.door === kind ? kind : 'unknown'];
    else if (kind !== was) door.note = '';
    if (found.ebs !== told) { told = found.ebs; tell(found.ebs); }
    if (kind !== 'open') { tries += 1; again(AGAIN_MS[kind] * (tries > MANY ? 6 : 1)); }
    if (changed) onChange(pressed);
  }
  // 보고 있지 않을 때 차례가 오면 확인하지 않고 다음 차례를 기다린다.
  function again(ms) { timer = setTimeout(() => { if (awake()) check(false); else again(ms); }, ms); }

  // 강의 화면을 펴거나 그 화면으로 돌아왔을 때 부른다. 부른 쪽이 곧바로 화면을 그린다(답이 오면 onChange).
  function look(url) {
    const was = door.kind;
    if (was === 'open' && url === link && Date.now() - at < FRESH_MS) return;
    if (was === 'open' || url !== link) told = null;
    if (was === 'open') door.kind = null; // 새로 확인할 때까지는 열린 것으로 보지 않는다
    link = url;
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
