// 부모 화면의 틀: 들어올 수 있는지 확인하고, 되면 아래쪽 탭 다섯 개를 보여 준다.
import { weekdayName } from '/dom.js';
import { h, clear, api, state, run, button, kstToday } from './shared.js';
import { showLogin, showClosed, showNewPassword } from './entry.js';
import { renderToday } from './today.js';
import { renderHistory } from './history.js';
import { renderTasks } from './tasks.js';
import { renderSettings } from './settings.js';
import { renderEbs } from './ebs.js';

const app = document.getElementById('app');
const TABS = [['today', '오늘'], ['history', '기록'], ['tasks', '과제'], ['ebs', 'EBS'], ['settings', '설정']];
let tab = 'today';
let refresh = null; // 지금 탭을 다시 불러오는 함수(있을 때만)
let turn = 0; // 탭을 바꾼 차례. 늦게 끝난 앞 탭이 refresh 를 바꾸지 못하게 한다

function frame(title, ...children) {
  clear(app).append(h('main', { class: 'wrap' },
    h('header', { class: 'top' }, h('h1', { class: 'hand' }, title)),
    h('p', { class: 'flash', id: 'flash', hidden: true, role: 'status' }),
    ...children));
}

async function showTab(name) {
  const mine = ++turn;
  tab = name; refresh = null;
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  // 탭마다 새 칸에 그린다. 앞 탭의 답이 늦게 와도 지금 탭을 덮지 않는다.
  const root = h('div', { id: 'view' }, h('p', { class: 'loading' }, '불러오는 중입니다'));
  document.getElementById('view').replaceWith(root);
  window.scrollTo(0, 0);
  let again = null;
  if (name === 'today') again = await renderToday(root);
  else if (name === 'history') await renderHistory(root);
  else if (name === 'tasks') await renderTasks(root);
  else if (name === 'ebs') again = await renderEbs(root);
  else await renderSettings(root, { logout, leave: boot });
  if (mine === turn) refresh = again;
}

async function logout() {
  await run(async () => { await api('POST', '/api/parent/logout', {}); });
  await boot();
}

async function shell() {
  state.onGate = boot;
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

document.addEventListener('visibilitychange', () => { if (!document.hidden && refresh) refresh(); });

// 로그인했는지, 가정이 승인됐는지를 서버에 물어 알맞은 화면을 연다. 로그인이 풀리거나 가정이 멈춰도 여기로 돌아온다.
async function boot() {
  turn += 1;
  refresh = null;
  let s;
  try {
    s = await api('GET', '/api/parent/state');
  } catch {
    frame('방학 알림장', h('section', { class: 'card' }, h('p', {}, '연결이 되지 않습니다.'), button('다시 시도', boot, 'main')));
    return;
  }
  if (!s.loggedIn) showLogin(s, boot);
  else if (s.status !== 'active') {
    showClosed(s, boot, logout);
    if (s.status === 'pending') refresh = boot; // 화면을 다시 볼 때마다 승인됐는지 확인한다
  } else if (s.mustChange) showNewPassword(boot, logout);
  else await shell();
}
boot();
