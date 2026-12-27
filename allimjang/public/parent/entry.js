// 부모 화면에 들어오기 전의 화면들: 로그인, 새 가정 신청, 초대 코드로 들어오기, 승인 대기, 새 비밀번호.
import { mountSprout } from '/sprout.js';
import { h, clear, api, state, run, button, field, toggle } from './shared.js';

const app = document.getElementById('app');
const ID_HINT = '영어 소문자, 숫자, 밑줄(_)로 3자 이상';

function screen(title, ...children) {
  clear(app).append(h('main', { class: 'wrap entry' },
    h('header', { class: 'top' }, h('h1', { class: 'hand' }, title)),
    h('p', { class: 'flash', id: 'flash', hidden: true, role: 'status' }),
    ...children));
  window.scrollTo(0, 0);
}

function sproutBox(options) {
  const box = h('div', { class: 'entry-sprout' });
  mountSprout(box, options);
  return box;
}

const text = (props) => h('input', { type: 'text', autocapitalize: 'none', spellcheck: 'false', ...props });
const idInput = () => text({ maxlength: 20, autocomplete: 'username' });
const newPassword = () => h('input', { type: 'password', maxlength: 72, autocomplete: 'new-password' });
const samePassword = (a, b) => { if (a.value !== b.value) throw new Error('비밀번호 두 칸이 서로 다릅니다'); };

// 보내는 동안 단추를 잠가 두 번 신청되지 않게 한다.
function formCard(submitLabel, work, ...children) {
  const submit = h('button', { class: 'btn main', type: 'submit' }, submitLabel);
  return h('form', {
    class: 'card', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      await run(work);
      submit.disabled = false;
    },
  }, ...children, submit);
}

// ───────── 로그인 ─────────
export function showLogin(info, enter) {
  state.onGate = null;
  const id = idInput();
  const pw = h('input', { type: 'password', maxlength: 72, autocomplete: 'current-password' });
  const back = () => showLogin(info, enter);
  screen('방학 알림장 부모 화면',
    formCard('들어가기', async () => {
      const login = (more) => api('POST', '/api/parent/login', { loginId: id.value, password: pw.value, ...more });
      try { await login(); } catch (e) {
        if (e.code !== 'CONFIRM_ID') throw e;
        const name = id.value.trim().toLowerCase();
        if (!window.confirm(`앞으로 쓸 아이디를 "${name}"(으)로 정할까요?\n한 번 정하면 바꿀 수 없습니다.`)) return;
        await login({ confirmId: true });
      }
      await enter();
    },
      h('div', { class: 'entry-head' }, sproutBox({ stage: 3, mood: 'happy' }), h('h2', { class: 'hand' }, '들어가기')),
      info.needsId ? h('div', { class: 'callout', id: 'needs-id' },
        h('strong', {}, '비밀번호만으로 들어오던 분은 아이디를 정해 주세요'),
        h('p', {}, '앞으로 쓸 아이디를 새로 지어 넣고, 비밀번호는 지금까지 쓰던 것을 넣으면 됩니다. 부모 중 한 분만 하고, 다른 분은 그분에게 초대 코드를 받아 들어오세요.')) : null,
      field('아이디', id, info.needsId ? ID_HINT : null),
      field('비밀번호', pw)),
    h('section', { class: 'card doors', 'aria-label': '처음 오신 분' },
      h('h2', { class: 'hand' }, '처음 오셨나요?'),
      h('button', { class: 'door', type: 'button', onclick: () => showJoin(back, enter) },
        h('span', { class: 'hand' }, '초대 코드로 들어오기'),
        h('span', { class: 'hint' }, '배우자가 이미 쓰고 있다면 여기로 들어오세요. 승인을 기다리지 않습니다.')),
      info.applyOpen ? h('button', { class: 'door', type: 'button', onclick: () => showApply(back, enter) },
        h('span', { class: 'hand' }, '새 가정 신청하기'),
        h('span', { class: 'hint' }, '우리 집에서 처음 쓴다면 신청해 주세요. 관리자가 승인하면 쓸 수 있습니다.'))
        : h('p', { class: 'hint' }, '지금은 새 가정 신청을 받지 않습니다.')),
    h('p', { class: 'entry-foot' }, h('a', { href: '/' }, '아이 화면으로 가기')));
}

// ───────── 새 가정 신청 ─────────
// 개인정보 안내. 숨기지 않고 신청 칸 바로 아래에 모두 보여 준다.
const PRIVACY = [
  ['모으는 것', '가정 이름, 부모 아이디, 아이 이름·학년·아이디, 과제와 학습 기록, 아이가 적은 소감, 퀴즈에서 고른 답, 인증 사진, 알림 받을 메일 주소, 접속 기록(시각, 인터넷 주소의 앞부분, 기기 종류)'],
  ['쓰는 곳', '하루 과제를 보여 주고, 했는지를 부모에게 알려 주는 데에만 씁니다'],
  ['보관 기간', '인증 사진은 7일, 접속 기록은 30일 뒤 지워집니다. 나머지는 가정을 지울 때까지 보관합니다'],
  ['보는 사람', '우리 가정의 부모만 봅니다. 관리자 화면에는 아이 이름, 기록, 소감, 퀴즈 결과, 사진이 나오지 않습니다'],
  ['관리자', '서버를 운영하는 사람이라 기술적으로는 자료에 접근할 수 있습니다. 비밀번호를 잊은 대표 부모에게 임시 비밀번호를 정해 줄 수 있고, 그때는 우리 가정의 접속 기록에 남습니다'],
  ['알림 메일', '관리자의 메일 계정에서 나갑니다. 아이 이름과 과제를 했는지만 들어가고 소감과 퀴즈 결과, 사진은 넣지 않습니다. EBS 강의가 새로 배정되면 강좌 이름을 알려 드립니다'],
  ['지우기', '신청한 부모(대표 부모)는 설정에서 우리 가정을 지울 수 있습니다. 계정, 기록, 사진이 모두 지워집니다. 승인 전이거나 멈춘 동안에는 관리자에게 부탁하면 됩니다'],
];

function showApply(back, enter) {
  const family = text({ maxlength: 20, autocomplete: 'off', placeholder: '예: 우리 가족' });
  const note = text({ maxlength: 60, autocomplete: 'off' });
  const id = idInput(); const pw = newPassword(); const again = newPassword();
  const agree = toggle('안내를 읽었습니다. 아이의 부모(법정대리인)로서 동의합니다', false);
  screen('새 가정 신청',
    formCard('신청하기', async () => {
      samePassword(pw, again);
      if (!agree.input.checked) throw new Error('개인정보 안내에 동의해야 신청할 수 있습니다');
      await api('POST', '/api/parent/apply', { familyName: family.value, loginId: id.value, password: pw.value, note: note.value, agree: true });
      await enter();
    },
    field('가정 이름', family, '관리자가 신청을 구별할 때 봅니다. 20자까지'),
    field('관리자에게 한마디', note, '누구인지 알아볼 수 있게 적어 주세요. 60자까지'),
    field('아이디', id, ID_HINT),
    field('비밀번호', pw, '8자 이상. 아이가 짐작하기 어려운 것으로'),
    field('비밀번호 한 번 더', again),
    h('section', { class: 'privacy', 'aria-label': '개인정보 안내' },
      h('h3', {}, '개인정보 안내'),
      h('dl', {}, PRIVACY.map(([name, words]) => h('div', {}, h('dt', {}, name), h('dd', {}, words))))),
    agree.row),
    h('div', { class: 'rowline' }, button('뒤로', back)));
}

// ───────── 초대 코드로 들어오기 ─────────
function showJoin(back, enter) {
  const code = h('input', { type: 'text', class: 'code-in', maxlength: 12, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const id = idInput(); const pw = newPassword(); const again = newPassword();
  screen('초대 코드로 들어오기',
    formCard('들어가기', async () => {
      samePassword(pw, again);
      await api('POST', '/api/parent/join', { inviteCode: code.value, loginId: id.value, password: pw.value });
      await enter();
    },
    field('초대 코드', code, '먼저 쓰고 있는 부모의 설정 탭에서 만든 8글자입니다'),
    field('내 아이디', id, ID_HINT),
    field('비밀번호', pw, '8자 이상. 아이가 짐작하기 어려운 것으로'),
    field('비밀번호 한 번 더', again)),
    h('div', { class: 'rowline' }, button('뒤로', back)));
}

// ───────── 승인 대기, 거절, 멈춤 ─────────
const CLOSED = {
  pending: {
    sprout: { stage: 1, mood: 'work' }, title: '관리자 승인을 기다리는 중입니다',
    lines: ['승인 결과는 메일로 알리지 않습니다. 관리자에게 신청했다고 알려 주시고, 이 화면을 다시 열어 확인해 주세요.', '7일 안에 승인되지 않으면 신청이 지워집니다.'],
  },
  rejected: {
    sprout: { stage: 0, mood: 'sleep' }, title: '신청이 받아들여지지 않았습니다',
    lines: ['잘못된 것 같으면 관리자에게 물어보세요. 이 신청은 7일 뒤 지워집니다.'],
  },
  paused: {
    sprout: { stage: 2, mood: 'sleep' }, title: '지금은 쓸 수 없습니다',
    lines: ['관리자가 잠시 멈춰 두었습니다. 관리자에게 물어보세요.', '아이 계정과 기록은 그대로 있습니다.'],
  },
};

export function showClosed(info, enter, logout) {
  state.onGate = enter;
  const c = CLOSED[info.status] || CLOSED.paused;
  screen('방학 알림장 부모 화면', h('section', { class: 'card closed', dataset: { status: info.status } },
    sproutBox(c.sprout),
    h('p', { class: 'hint' }, info.familyName),
    h('h2', { class: 'hand' }, c.title),
    c.lines.map((line) => h('p', {}, line)),
    h('div', { class: 'rowline' }, button('로그아웃', logout), button('다시 확인', () => run(enter), 'main'))));
}

// ───────── 임시 비밀번호로 들어온 뒤 ─────────
export function showNewPassword(enter, logout) {
  state.onGate = enter;
  const current = h('input', { type: 'password', maxlength: 72, autocomplete: 'current-password' });
  const next = newPassword(); const again = newPassword();
  screen('새 비밀번호 정하기',
    formCard('바꾸고 들어가기', async () => {
      samePassword(next, again);
      await api('PUT', '/api/parent/password', { current: current.value, next: next.value });
      await enter();
    },
    h('p', {}, '임시 비밀번호로 들어왔습니다. 나만 아는 새 비밀번호를 정하면 화면이 열립니다.'),
    field('임시 비밀번호', current),
    field('새 비밀번호', next, '8자 이상. 아이가 짐작하기 어려운 것으로'),
    field('새 비밀번호 한 번 더', again)),
    h('div', { class: 'rowline' }, button('로그아웃', logout)));
}
