// 관리자 화면: 가입 신청 승인, 가정 관리, 알림 메일을 보낼 지메일 연결. 아이의 이름·기록·소감·사진은 이 화면에 나오지 않는다.
import { clockLabel, dayLabel } from '/dom.js';
import { h, clear, api, state, run, button, field, toggle, flash, eventsCard } from '/parent/shared.js';

const app = document.getElementById('app');
const APP_PASSWORD_URL = 'https://myaccount.google.com/apppasswords';
const TWO_STEP_URL = 'https://myaccount.google.com/signinoptions/twosv';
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
  field('관리자 비밀번호', pw, '8자 이상. 이 비밀번호는 화면에서 되찾을 수 없으니 꼭 적어 두세요'),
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
  NO_MAILBOX: '지메일 연결이 풀렸습니다. "암호 다시 넣기"를 눌러 연결해 주세요',
  LIMIT: '오늘 보낼 수 있는 메일 수를 넘었습니다. 내일 다시 해 주세요',
  BAD_LOGIN: '구글이 암호를 받아 주지 않았습니다. 암호를 만든 지메일 주소가 맞는지, 16글자를 모두 붙여 넣었는지 확인해 주세요',
  MAIL_REFUSED: '구글이 지금은 메일을 받아 주지 않습니다. 10분쯤 뒤에 다시 눌러 주세요',
  MAIL_UNREACHABLE: '구글에 연결하지 못했습니다. 잠시 뒤에 다시 눌러 주세요',
};
const link = (href, label, cls) => h('a', { href, class: cls, target: '_blank', rel: 'noopener noreferrer' }, label);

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

// 지메일을 처음 연결하는 순서. 구글이 만들어 준 암호를 받아 와서 붙여 넣는 것이 전부다.
function connectSteps(s, draw) {
  const plain = { autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' };
  const mail = h('input', { type: 'email', maxlength: 80, ...plain, value: s.adminMail, placeholder: '…@gmail.com' });
  const pass = h('input', { type: 'text', maxlength: 60, ...plain, class: 'app-pass' });
  const go = button('연결하고 시험 메일 받기', () => run(async () => {
    go.disabled = true;
    try {
      const r = await api('PUT', '/api/admin/mail', { mail: mail.value, pass: pass.value });
      if (r.sent) { await draw(); flash('연결했습니다. 시험 메일을 보냈으니 지메일을 열어 확인해 주세요'); }
      else flash(WHY[r.reason] || WHY.MAIL_UNREACHABLE, true);
    } finally { go.disabled = false; }
  }), 'main');
  const step = (title, ...rest) => h('li', {}, h('div', { class: 'step' }, h('h3', {}, title), ...rest));
  return h('div', { class: 'connect', id: 'connect' },
    h('ol', { class: 'steps' },
      step('구글에서 암호 만들기',
        h('p', {}, '단추를 누르면 구글 화면이 열립니다. "앱 이름" 칸에 알림장이라고 적고 만들기를 누르세요.'),
        link(APP_PASSWORD_URL, '구글 화면 열기', 'btn')),
      step('구글이 보여 주는 글자 복사하기',
        h('p', {}, '아래처럼 생긴 영어 16글자가 나옵니다. 복사하세요(휴대전화는 길게 누르면 됩니다). 외울 필요는 없습니다.'),
        h('div', { class: 'sample', 'aria-label': '16글자의 예' }, ['abcd', 'efgh', 'ijkl', 'mnop'].map((t) => h('span', {}, t)))),
      step('여기에 붙여 넣기',
        field('내 지메일 주소', mail), field('복사한 16글자', pass, '평소 쓰는 구글 비밀번호가 아닙니다'), go)),
    h('details', {}, h('summary', {}, '구글 화면에 만드는 칸이 없나요?'),
      h('p', {}, '구글의 "2단계 인증"이 꺼져 있으면 암호를 만들 수 없습니다. 먼저 켜고 1번부터 다시 하면 됩니다.'),
      link(TWO_STEP_URL, '2단계 인증 켜기', 'btn small')),
    h('p', { class: 'hint' }, '이 16글자를 아는 사람은 내 지메일을 읽고 보낼 수 있으니 다른 사람에게 알려 주지 마세요. 앱은 잠가서 보관하고 메일을 보낼 때만 씁니다. 구글의 같은 화면에서 언제든 지울 수 있습니다.'));
}

function mailCard(s, draw) {
  const card = h('section', { class: 'card', id: 'mail-card' }, h('h2', { class: 'hand' }, '알림 메일'));
  if (!s.mailOn) {
    card.append(h('p', {}, '아이가 과제를 했는지 부모에게 메일로 알리려면, 내 지메일을 한 번만 연결하면 됩니다.'), connectSteps(s, draw));
    return card;
  }
  const sendTest = () => run(async () => {
    const r = await api('POST', '/api/admin/mail/test', {});
    await draw();
    if (r.sent) flash('시험 메일을 보냈습니다. 지메일을 열어 확인해 주세요');
    else flash(WHY[r.reason] || WHY.MAIL_UNREACHABLE, true);
  });
  const cut = () => run(async () => {
    if (!window.confirm('지메일 연결을 끊을까요? 다시 연결할 때까지 어느 가정에도 알림 메일이 나가지 않습니다.')) return;
    await api('DELETE', '/api/admin/mail');
    await draw();
    flash('연결을 끊었습니다. 구글의 암호 화면에서도 지우면 그 암호는 다시 쓸 수 없습니다');
  });
  const again = button('암호 다시 넣기', () => { actions.replaceWith(connectSteps(s, draw)); }, 'small');
  const actions = h('div', { class: 'rowline end' }, button('연결 끊기', cut, 'small warn'), s.mailBroken ? '' : again, button('시험 메일 보내기', sendTest, 'small'));
  const bar = h('i', {});
  bar.style.width = `${Math.min(100, Math.round((s.mailToday / s.mailLimit) * 100))}%`;
  card.append(
    s.mailBroken
      ? h('p', { class: 'callout bad', id: 'mail-broken' }, h('strong', {}, '메일이 나가지 않고 있습니다.'), '구글이 암호를 받아 주지 않았습니다. 구글 비밀번호를 바꾸면 이 암호도 함께 없어집니다. 아래에서 새로 만들어 넣어 주세요.')
      : h('p', { class: 'linked', id: 'mail-linked' }, h('strong', {}, s.adminMail), ' 에서 알림 메일이 나갑니다. 새 가입 신청도 이 주소로 알려 드립니다.'),
    s.mailBroken ? connectSteps(s, draw) : h('p', { class: 'hint' }, '내 아이의 알림도 받으려면 ', h('a', { href: '/parent/' }, '부모 화면'), '의 설정에 받을 주소를 넣어 주세요.'),
    h('p', {}, `오늘 보낸 메일 ${s.mailToday}통 / 하루 ${s.mailLimit}통`),
    h('div', { class: s.mailLimitReached ? 'meter full' : 'meter', 'aria-hidden': 'true' }, bar),
    s.mailLimitReached ? h('p', { class: 'callout', id: 'mail-limit' }, '오늘 보낼 수 있는 수를 다 썼습니다. 남은 알림은 오늘 나가지 않습니다.') : '',
    actions);
  return card;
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
    h('div', { class: 'rowline' }, field('지금 비밀번호', current), field('새 비밀번호', next, '8자 이상')),
    h('div', { class: 'rowline end' }, button('바꾸기', save)));
}

async function renderSettings(root) {
  const draw = async () => {
    const s = await api('GET', '/api/admin/settings');
    clear(root).append(mailCard(s, draw), applyCard(s, draw), passwordCard(),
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
