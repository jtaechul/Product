// 부모 화면의 틀: 처음 설정, 로그인, 아래쪽 탭 다섯 개.
import { weekdayName } from '/dom.js';
import { h, clear, api, state, run, button, field, kstToday } from './shared.js';
import { renderToday } from './today.js';
import { renderHistory } from './history.js';
import { renderTasks } from './tasks.js';
import { renderSettings } from './settings.js';

const app = document.getElementById('app');
const TABS = [['today', '오늘'], ['history', '기록'], ['tasks', '과제'], ['ebs', 'EBS'], ['settings', '설정']];
let tab = 'today';
let refresh = null; // 지금 탭을 다시 불러오는 함수(있을 때만)

function frame(title, ...children) {
  clear(app).append(h('main', { class: 'wrap' },
    h('header', { class: 'top' }, h('h1', { class: 'hand' }, title)),
    h('p', { class: 'flash', id: 'flash', hidden: true, role: 'status' }),
    ...children));
}

function setupView() {
  const code = h('input', { type: 'text', maxlength: 16, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const pw = h('input', { type: 'password', maxlength: 72, autocomplete: 'new-password' });
  const again = h('input', { type: 'password', maxlength: 72, autocomplete: 'new-password' });
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (pw.value !== again.value) throw new Error('비밀번호 두 칸이 서로 다릅니다');
      await api('POST', '/api/parent/setup', { setupCode: code.value, password: pw.value });
      await shell();
    });
  };
  frame('방학 알림장 처음 설정', h('form', { class: 'card', onsubmit: submit },
    h('p', {}, '처음 한 번만 하는 설정입니다. 받은 설치 코드를 넣고, 부모 화면에 쓸 비밀번호를 정해 주세요.'),
    field('설치 코드', code, '영어와 숫자 10글자입니다'),
    field('새 비밀번호', pw, '8자 이상. 아이가 짐작하기 어려운 것으로 정해 주세요'),
    field('새 비밀번호 한 번 더', again),
    h('button', { class: 'btn main', type: 'submit' }, '설정 마치기')));
  code.focus();
}

function loginView() {
  const pw = h('input', { type: 'password', maxlength: 72, autocomplete: 'current-password' });
  const submit = (e) => {
    e.preventDefault();
    run(async () => { await api('POST', '/api/parent/login', { password: pw.value }); await shell(); });
  };
  frame('방학 알림장 부모 화면', h('form', { class: 'card', onsubmit: submit },
    field('부모 비밀번호', pw),
    h('button', { class: 'btn main', type: 'submit' }, '들어가기')),
  h('p', {}, h('a', { href: '/' }, '아이 화면으로 가기')));
  pw.focus();
}

function ebsPlaceholder(root) {
  clear(root).append(h('section', { class: 'card' },
    h('h2', { class: 'hand' }, 'EBS 강의'),
    h('p', {}, '학년에 맞는 EBS 강의를 골라 주간 계획으로 넣는 기능을 준비하고 있습니다.')));
}

async function showTab(name) {
  tab = name; refresh = null;
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  const root = document.getElementById('view');
  clear(root).append(h('p', { class: 'loading' }, '불러오는 중입니다'));
  window.scrollTo(0, 0);
  if (name === 'today') refresh = await renderToday(root);
  else if (name === 'history') await renderHistory(root);
  else if (name === 'tasks') await renderTasks(root);
  else if (name === 'ebs') ebsPlaceholder(root);
  else await renderSettings(root, { logout });
}

async function logout() {
  await run(async () => { await api('POST', '/api/parent/logout', {}); });
  loginView();
}

async function shell() {
  const today = kstToday();
  const [, m, d] = today.split('-').map(Number);
  clear(app).append(
    h('main', { class: 'wrap' },
      h('header', { class: 'top' }, h('h1', { class: 'hand' }, '방학 알림장'), h('p', {}, `${m}월 ${d}일 ${weekdayName(today)}요일 · 부모 화면`)),
      h('p', { class: 'flash', id: 'flash', hidden: true, role: 'status' }),
      h('div', { id: 'view' })),
    h('nav', { class: 'tabs', 'aria-label': '부모 화면 메뉴' }, h('div', { class: 'tabs-in' },
      TABS.map(([name, label]) => h('button', { class: 'tab hand', type: 'button', dataset: { tab: name }, onclick: () => showTab(name) }, label)))));
  await showTab(tab);
}

state.onLoggedOut = loginView;
document.addEventListener('visibilitychange', () => { if (!document.hidden && refresh) refresh(); });

async function boot() {
  try {
    const s = await api('GET', '/api/parent/state');
    if (s.needsSetup) setupView();
    else if (!s.loggedIn) loginView();
    else await shell();
  } catch {
    frame('방학 알림장', h('section', { class: 'card' }, h('p', {}, '연결이 되지 않습니다.'), button('다시 시도', boot, 'main')));
  }
}
boot();
