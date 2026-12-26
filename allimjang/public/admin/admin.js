// 관리자 화면: 가입 신청 승인, 가정 관리, 메일 발송 창구. 아이의 이름·기록·소감·사진은 이 화면에 나오지 않는다.
import { clockLabel, dayLabel } from '/dom.js';
import { h, clear, api, state, run, button, field, toggle, flash, eventsCard } from '/parent/shared.js';

const app = document.getElementById('app');
const GUIDE_URL = 'https://github.com/jtaechul/Product/blob/main/allimjang/docs/mail-setup-guide.md';
const TABS = [['homes', '가정'], ['settings', '운영 설정'], ['events', '접속 기록']];
const EVENT_NAME = { admin_setup: '관리자 처음 설정', admin_login: '관리자 로그인', apply: '가입 신청' };
const SAFE_FAMILIES = 12; // 이보다 많으면 메일이 하루 한도에 닿을 수 있다
let tab = 'homes';

const password = (kind) => h('input', { type: 'password', maxlength: 72, autocomplete: kind });
const dateOf = (iso) => (iso ? dayLabel(iso.length === 10 ? `${iso}T00:00:00+09:00` : iso) : '아직 없음');

function frame(title, ...children) {
  clear(app).append(h('main', { class: 'wrap entry' },
    h('header', { class: 'top' }, h('h1', { class: 'hand' }, title)),
    h('p', { class: 'flash', id: 'flash', hidden: true, role: 'status' }),
    ...children));
}
const form = (work, ...children) => h('form', { class: 'card', novalidate: true, onsubmit: (e) => { e.preventDefault(); run(work); } }, ...children);

function setupView() {
  state.onGate = null;
  const code = h('input', { type: 'text', class: 'code-in', maxlength: 16, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const pw = password('new-password'); const again = password('new-password');
  frame('관리자 처음 설정', form(async () => {
    if (pw.value !== again.value) throw new Error('비밀번호 두 칸이 서로 다릅니다');
    await api('POST', '/api/admin/setup', { setupCode: code.value, password: pw.value });
    await boot();
  },
  h('p', {}, '처음 한 번만 하는 설정입니다. 받은 관리자 설치 코드를 넣고, 관리자 화면에 쓸 비밀번호를 정해 주세요.'),
  field('관리자 설치 코드', code, '영어와 숫자 10글자입니다'),
  field('관리자 비밀번호', pw, '12자 이상. 이 비밀번호는 화면에서 되찾을 수 없으니 꼭 적어 두세요'),
  field('관리자 비밀번호 한 번 더', again),
  h('button', { class: 'btn main', type: 'submit' }, '설정 마치기')));
}

function loginView() {
  state.onGate = null;
  const pw = password('current-password');
  frame('방학 알림장 관리자', form(async () => { await api('POST', '/api/admin/login', { password: pw.value }); await boot(); },
    field('관리자 비밀번호', pw),
    h('button', { class: 'btn main', type: 'submit' }, '들어가기')),
  h('p', { class: 'entry-foot' }, h('a', { href: '/parent/' }, '부모 화면으로 가기')));
}

// ───────── 가정 탭 ─────────
const act = (f, action, body = {}) => api('POST', `/api/admin/families/${f.id}/${action}`, body);

function requestCard(f, draw) {
  const approve = () => run(async () => { await act(f, 'approve'); await draw(); }, `${f.name}의 신청을 승인했습니다. 신청한 분에게 알려 주세요`);
  const reject = () => run(async () => {
    if (!window.confirm(`${f.name}의 신청을 거절할까요? 신청한 분의 화면에 "받아들여지지 않았습니다"가 보입니다.`)) return false;
    await act(f, 'reject'); await draw();
  }, '신청을 거절했습니다');
  return h('section', { class: 'card request', dataset: { family: f.id } },
    h('blockquote', { class: 'hand' }, f.note),
    h('dl', { class: 'facts' },
      h('dt', {}, '가정 이름'), h('dd', {}, f.name), h('dt', {}, '부모 아이디'), h('dd', {}, f.owner || ''),
      h('dt', {}, '신청한 때'), h('dd', {}, `${dayLabel(f.createdAt)} ${clockLabel(f.createdAt)}`)),
    h('div', { class: 'rowline end' }, button('거절', reject, 'warn'), button('승인', approve, 'main')));
}

function removeFamily(f, draw) {
  return run(async () => {
    if (!window.confirm(`${f.name}을(를) 지울까요? 부모와 아이 계정, 과제, 기록, 사진이 모두 지워지고 되돌릴 수 없습니다.`)) return false;
    const typed = window.prompt(`정말 지우려면 가정 이름 "${f.name}"을 그대로 적어 주세요.`);
    if (typed === null) return false;
    await act(f, 'delete', { name: typed });
    await draw();
  }, '가정을 지웠습니다');
}

function homeRow(f, draw) {
  const paused = f.status === 'paused';
  const pause = () => run(async () => {
    if (!window.confirm(`${f.name}을(를) 멈출까요? 부모와 아이가 화면을 쓸 수 없게 됩니다. 자료는 그대로 남습니다.`)) return false;
    await act(f, 'pause'); await draw();
  }, '멈췄습니다');
  const resume = () => run(async () => { await act(f, 'resume'); await draw(); }, '다시 쓸 수 있게 했습니다');
  const temp = password('new-password');
  const tempForm = h('div', { class: 'form', hidden: true },
    h('p', { class: 'hint' }, '대표 부모가 비밀번호를 잊었을 때만 써 주세요. 그 가정의 접속 기록에 "관리자가 정함"으로 남습니다.'),
    field('임시 비밀번호', temp, '8자 이상. 대표 부모에게 직접 알려 주면, 들어온 뒤 새 비밀번호를 정하게 됩니다'),
    h('div', { class: 'rowline end' }, button('임시 비밀번호로 바꾸기', () => run(async () => {
      await act(f, 'owner-password', { password: temp.value });
      temp.value = ''; tempForm.hidden = true;
    }, '임시 비밀번호를 정했습니다. 대표 부모에게 직접 알려 주세요'), 'main')));
  return h('div', { class: paused ? 'home paused' : 'home', dataset: { family: f.id } },
    h('div', { class: 'home-head' }, h('h3', { class: 'hand' }, f.name), h('span', { class: paused ? 'badge sent' : 'badge ok' }, paused ? '멈춤' : '사용 중')),
    h('dl', { class: 'facts' },
      h('dt', {}, '사람'), h('dd', {}, `부모 ${f.parents}명, 아이 ${f.kids}명`),
      h('dt', {}, '대표 부모'), h('dd', {}, f.owner || '아이디를 아직 정하지 않음'),
      h('dt', {}, '만든 날'), h('dd', {}, dateOf(f.createdAt)),
      h('dt', {}, '마지막으로 쓴 날'), h('dd', {}, dateOf(f.lastUsed))),
    h('div', { class: 'rowline end' },
      button('지우기', () => removeFamily(f, draw), 'small warn'),
      button('임시 비밀번호', () => { tempForm.hidden = !tempForm.hidden; if (!tempForm.hidden) temp.focus(); }, 'small'),
      paused ? button('다시 쓰기', resume, 'small main') : button('멈추기', pause, 'small')),
    tempForm);
}

function rejectedRow(f, draw) {
  return h('div', { class: 'home', dataset: { family: f.id } },
    h('div', { class: 'home-head' }, h('h3', { class: 'hand' }, f.name), h('span', { class: 'badge' }, '거절함')),
    h('p', { class: 'hint' }, `${f.owner}, ${dateOf(f.decidedAt)}에 거절했습니다. 한마디: ${f.note}`),
    h('div', { class: 'rowline end' },
      button('지우기', () => removeFamily(f, draw), 'small warn'),
      button('다시 승인', () => run(async () => { await act(f, 'approve'); await draw(); }, '승인했습니다. 신청한 분에게 알려 주세요'), 'small')));
}

async function renderHomes(root) {
  const draw = async () => {
    const [{ families }, s] = await Promise.all([api('GET', '/api/admin/families'), api('GET', '/api/admin/settings')]);
    const by = (...list) => families.filter((f) => list.includes(f.status));
    const waiting = by('pending'); const homes = by('active', 'paused'); const rejected = by('rejected');
    showCounts(waiting.length, `가정 ${by('active').length} / ${s.maxFamilies}`);
    clear(root).append(
      ...(waiting.length ? waiting.map((f) => requestCard(f, draw)) : [h('section', { class: 'card' },
        h('h2', { class: 'hand' }, '기다리는 신청이 없습니다'),
        h('p', { class: 'hint' }, s.applyOpen ? '누군가 부모 화면에서 "새 가정 신청하기"를 누르면 여기에 나옵니다. 7일 안에 정하지 않은 신청은 지워집니다.' : '지금은 신청을 받지 않습니다. 운영 설정에서 켤 수 있습니다.'))]),
      h('section', { class: 'card', id: 'homes' },
        h('h2', { class: 'hand' }, '가정 목록'),
        homes.length ? homes.map((f) => homeRow(f, draw)) : h('p', { class: 'empty' }, '아직 쓰는 가정이 없습니다.')),
    );
    if (rejected.length) root.append(h('section', { class: 'card', id: 'rejected' }, h('h2', { class: 'hand' }, '거절한 신청'), h('p', { class: 'hint' }, '7일 뒤 지워집니다.'), rejected.map((f) => rejectedRow(f, draw))));
  };
  await run(draw);
}

// ───────── 운영 설정 탭 ─────────
const WHY = {
  NO_ADDRESS: '관리자 메일 주소를 넣고 저장한 뒤 다시 눌러 주세요',
  NO_RELAY: '발송 창구 주소와 열쇠를 넣고 저장한 뒤 다시 눌러 주세요',
  LIMIT: '오늘 보낼 수 있는 메일 수를 넘었습니다. 내일 다시 해 주세요',
  RELAY_REFUSED: '발송 창구가 거절했습니다. 구글 쪽 RELAY_KEY 값이 이 화면에서 만든 열쇠와 같은지 확인해 주세요',
  RELAY_UNREACHABLE: '발송 창구에 연결하지 못했습니다. 발송 창구 주소를 확인해 주세요',
};
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(30)), (b) => b.toString(16).padStart(2, '0')).join('');

function applyCard(s, draw) {
  const open = toggle('새 가정 신청 받기', s.applyOpen);
  const max = h('input', { type: 'number', min: 1, max: s.maxFamiliesTop, inputmode: 'numeric', value: s.maxFamilies });
  const warn = h('p', { class: 'callout', id: 'max-warning' }, `가정이 ${SAFE_FAMILIES}곳을 넘으면 하루에 보낼 수 있는 메일 수에 닿아 메일이 일부 빠질 수 있습니다.`);
  const show = () => { warn.hidden = !(Number(max.value) > SAFE_FAMILIES); };
  max.addEventListener('input', show); show();
  const save = () => run(async () => {
    await api('PUT', '/api/admin/settings', { applyOpen: open.input.checked, maxFamilies: Number(max.value) });
    await draw();
  }, '저장했습니다');
  return h('section', { class: 'card', id: 'apply-card' },
    h('h2', { class: 'hand' }, '가입 신청'),
    open.row,
    field('함께 쓸 수 있는 가정 수', max, `1~${s.maxFamiliesTop}곳`), warn,
    h('div', { class: 'rowline end' }, button('저장', save, 'main')));
}

function mailCard(s, draw) {
  const mail = h('input', { type: 'email', maxlength: 100, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: s.adminMail });
  const url = h('input', { type: 'url', maxlength: 300, value: s.relayUrl, placeholder: 'https://script.google.com/…' });
  const keyBox = h('input', { type: 'text', readonly: true, hidden: true, 'aria-label': '새 열쇠' });
  const copy = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => run(async () => { await navigator.clipboard.writeText(keyBox.value); }, '열쇠를 복사했습니다') }, '열쇠 복사');
  const keyState = h('span', { class: 'hint' }, s.relayKeySet ? '열쇠가 저장되어 있습니다.' : '아직 열쇠가 없습니다.');
  const makeKey = () => run(async () => {
    if (s.relayKeySet && !window.confirm('열쇠를 새로 만들까요? 구글 발송 창구의 RELAY_KEY 값도 새 열쇠로 바꿔야 메일이 갑니다.')) return false;
    const key = newKey();
    await api('PUT', '/api/admin/settings', { relayKey: key });
    s.relayKeySet = true;
    keyBox.value = key; keyBox.hidden = false; copy.hidden = false;
    keyState.textContent = '새 열쇠를 저장했습니다. 이 화면을 벗어나면 다시 볼 수 없으니 지금 복사해 주세요.';
  });
  const save = () => run(async () => {
    await api('PUT', '/api/admin/settings', { adminMail: mail.value.trim(), relayUrl: url.value.trim() });
    await draw();
  }, '저장했습니다');
  const sendTest = () => run(async () => {
    const r = await api('POST', '/api/admin/mail/test', {});
    if (r.sent) { await draw(); flash('시험 메일을 보냈습니다. 받은편지함을 확인해 주세요(스팸함도 함께)'); }
    else flash(WHY[r.reason] || '발송 창구가 오류를 답했습니다. 구글 쪽 배포 설정(액세스 권한: 모든 사용자)을 확인해 주세요', true);
    return false;
  });
  const bar = h('i', {});
  bar.style.width = `${Math.min(100, Math.round((s.mailToday / s.mailLimit) * 100))}%`;
  return h('section', { class: 'card', id: 'mail-card' },
    h('h2', { class: 'hand' }, '메일 발송 창구'),
    h('p', { class: 'hint' }, '모든 가정의 알림 메일이 이 창구로 나가고, 보낸 메일은 관리자의 보낸편지함에 남습니다. ',
      h('a', { href: GUIDE_URL, target: '_blank', rel: 'noopener noreferrer' }, '설정 안내서 열기')),
    h('p', {}, `오늘 보낸 메일 ${s.mailToday}통 / 하루 ${s.mailLimit}통`),
    h('div', { class: s.mailLimitReached ? 'meter full' : 'meter', 'aria-hidden': 'true' }, bar),
    s.mailLimitReached ? h('p', { class: 'callout', id: 'mail-limit' }, '오늘 발송 한도에 닿았습니다. 남은 알림은 오늘 나가지 않습니다.') : null,
    field('관리자 메일 주소', mail, '새 가입 신청이 들어오면 이 주소로 알립니다'),
    field('발송 창구 주소', url, '구글 앱스 스크립트의 웹 앱 주소입니다'),
    h('div', { class: 'rowline' }, button(s.relayKeySet ? '열쇠 새로 만들기' : '열쇠 만들기', makeKey, 'small'), copy, keyState),
    keyBox,
    h('div', { class: 'rowline end' }, button('시험 메일 보내기', sendTest), button('저장', save, 'main')));
}

function passwordCard() {
  const current = password('current-password'); const next = password('new-password');
  const save = () => run(async () => {
    await api('PUT', '/api/admin/password', { current: current.value, next: next.value });
    current.value = ''; next.value = '';
  }, '비밀번호를 바꿨습니다. 다른 기기에서는 다시 로그인해야 합니다');
  return h('section', { class: 'card', id: 'password-card' },
    h('h2', { class: 'hand' }, '관리자 비밀번호 바꾸기'),
    h('p', { class: 'hint' }, '이 비밀번호를 잊으면 화면에서는 되찾을 수 없습니다. 안전한 곳에 적어 두세요.'),
    h('div', { class: 'rowline' }, field('지금 비밀번호', current), field('새 비밀번호', next, '12자 이상')),
    h('div', { class: 'rowline end' }, button('바꾸기', save)));
}

async function renderSettings(root) {
  const draw = async () => {
    const s = await api('GET', '/api/admin/settings');
    clear(root).append(applyCard(s, draw), mailCard(s, draw), passwordCard(),
      h('p', { class: 'hint' }, s.cronLastRun ? `알림을 살피는 정시 작업이 마지막으로 돈 때: ${dayLabel(s.cronLastRun)} ${clockLabel(s.cronLastRun)}` : '정시 작업이 아직 돌지 않았습니다.'),
      h('div', { class: 'rowline end' }, button('로그아웃', logout)));
  };
  await run(draw);
}

async function renderEvents(root) {
  await run(async () => {
    const { events } = await api('GET', '/api/admin/auth-events');
    clear(root).append(eventsCard(events, EVENT_NAME, '관리자 로그인과 가입 신청만 보입니다. 모르는 기기에서 로그인한 기록이 있으면 비밀번호를 바꿔 주세요.', ['admin', 'apply']));
  });
}

// ───────── 틀 ─────────
function showCounts(waiting, seats) {
  const badge = document.getElementById('waiting');
  badge.textContent = String(waiting); badge.hidden = waiting === 0;
  const seat = document.getElementById('seats');
  seat.textContent = seats; seat.hidden = false;
}

async function showTab(name) {
  tab = name;
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  const root = document.getElementById('view');
  clear(root).append(h('p', { class: 'loading' }, '불러오는 중입니다'));
  window.scrollTo(0, 0);
  await { homes: renderHomes, settings: renderSettings, events: renderEvents }[name](root);
}

async function logout() {
  await run(async () => { await api('POST', '/api/admin/logout', {}); });
  await boot();
}

async function shell() {
  state.onGate = boot;
  clear(app).append(
    h('main', { class: 'wrap' },
      h('header', { class: 'top' }, h('h1', { class: 'hand' }, '방학 알림장 관리자'), h('p', { class: 'seats hand', id: 'seats', hidden: true })),
      h('p', { class: 'flash', id: 'flash', hidden: true, role: 'status' }),
      h('div', { id: 'view' })),
    h('nav', { class: 'tabs', 'aria-label': '관리자 화면 메뉴' }, h('div', { class: 'tabs-in' },
      TABS.map(([name, label]) => h('button', { class: 'tab hand', type: 'button', dataset: { tab: name }, onclick: () => showTab(name) },
        label, name === 'homes' ? h('span', { class: 'waiting', id: 'waiting', hidden: true, 'aria-label': '기다리는 신청' }) : null)))));
  await showTab(tab);
}

async function boot() {
  try {
    const s = await api('GET', '/api/admin/state');
    if (s.needsSetup) setupView();
    else if (!s.loggedIn) loginView();
    else await shell();
  } catch {
    frame('방학 알림장 관리자', h('section', { class: 'card' }, h('p', {}, '연결이 되지 않습니다.'), button('다시 시도', boot, 'main')));
  }
}
boot();
