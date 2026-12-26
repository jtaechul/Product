// 설정 탭: 가족 코드, 아이 계정, 방학 기간, 메일 알림, 부모 비밀번호, 접속 기록.
import { clockLabel, dayLabel } from '/dom.js';
import { h, clear, api, state, run, button, field, flash } from './shared.js';

const GUIDE_URL = 'https://github.com/jtaechul/Product/blob/main/allimjang/docs/mail-setup-guide.md';
const EVENT_NAME = { kid_login: '아이 로그인', signup: '아이 가입', parent_login: '부모 로그인', setup: '처음 설정' };
const hours = (value) => h('select', { value }, Array.from({ length: 24 }, (_, i) => h('option', { value: i }, `${i}시`)));
const toggle = (label, checked) => {
  const input = h('input', { type: 'checkbox', checked });
  return { input, row: h('label', { class: 'switch' }, input, label) };
};

function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(30));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function familyCard(s, redraw) {
  const open = toggle('새 아이 가입 받기', s.signupOpen);
  open.input.addEventListener('change', () => run(async () => {
    await api('PUT', '/api/parent/settings', { signupOpen: open.input.checked });
    await redraw();
  }, open.input.checked ? '가입을 받습니다' : '가입을 닫았습니다'));
  const rotate = () => run(async () => {
    if (!window.confirm('가족 코드를 새로 만들까요? 이전 코드로는 더 가입할 수 없습니다.')) return false;
    await api('POST', '/api/parent/family-code/rotate', {});
    await redraw();
  }, '가족 코드를 바꿨습니다');
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '가족 코드'),
    h('p', { class: 'hint' }, '아이 화면의 "처음 만들기"에서 한 번만 넣는 코드입니다.'),
    h('p', { class: 'code hand' }, s.familyCode),
    s.signupOpen && s.kids.length >= 2 ? h('p', { class: 'flash' }, '아이들 가입이 끝났으면 아래 스위치를 꺼 주세요. 꺼 두면 코드를 아는 사람도 새로 가입할 수 없습니다.') : null,
    open.row,
    h('div', { class: 'rowline end' }, button('코드 새로 만들기', rotate, 'small')));
}

function kidRow(kid, redraw) {
  const name = h('input', { type: 'text', maxlength: 20, value: kid.name });
  const grade = h('select', { value: kid.grade || '' },
    kid.grade ? null : h('option', { value: '' }, '미입력'), [1, 2, 3, 4, 5, 6].map((g) => h('option', { value: g }, `${g}학년`)));
  const password = h('input', { type: 'password', maxlength: 72, autocomplete: 'new-password', placeholder: '새 비밀번호(4자 이상)' });
  const save = () => run(async () => {
    const body = { name: name.value };
    if (grade.value !== '') body.grade = Number(grade.value);
    if (body.grade && kid.grade && body.grade !== kid.grade
      && !window.confirm('학년을 바꾸면 지금의 EBS 강의 과제가 멈춥니다. 바꾼 뒤 EBS 탭에서 새 학년의 강의를 골라 주세요. 계속할까요?')) return false;
    const saved = await api('PUT', `/api/parent/kids/${kid.id}`, body);
    await redraw();
    if (saved.ebsAssigned) flash(`저장했습니다. ${saved.grade}학년 EBS 강의 ${saved.ebsAssigned}개를 날마다(주말은 줄여서) 배정했습니다. EBS 탭에서 바꿀 수 있습니다`);
    else if (saved.gradeChanged) flash('저장했습니다. 이전 학년의 EBS 강의는 멈췄습니다. EBS 탭에서 새 학년의 강의를 골라 주세요');
    else flash('저장했습니다');
  });
  const reset = () => run(async () => {
    await api('POST', `/api/parent/kids/${kid.id}/password`, { password: password.value });
    password.value = '';
  }, `${kid.name}의 비밀번호를 바꿨습니다. 아이 기기에서 다시 로그인해야 합니다`);
  const remove = () => run(async () => {
    if (!window.confirm(`${kid.name}의 계정을 지울까요? 과제, 기록, 사진이 모두 지워지고 되돌릴 수 없습니다.`)) return false;
    if (window.prompt(`정말 지우려면 아이 이름 "${kid.name}"을 그대로 적어 주세요.`) !== kid.name) { flash('이름이 달라 지우지 않았습니다', true); return false; }
    await api('DELETE', `/api/parent/kids/${kid.id}`);
    await redraw();
  }, '계정을 지웠습니다');
  return h('div', { class: 'kidrow' },
    h('h3', {}, `${kid.name} (아이디 ${kid.loginId})`),
    h('div', { class: 'rowline' }, field('이름', name), field('학년', grade)),
    h('div', { class: 'rowline end' }, button('이름·학년 저장', save, 'small')),
    h('div', { class: 'rowline' }, field('비밀번호 다시 정하기', password)),
    h('div', { class: 'rowline end' }, button('계정 지우기', remove, 'small warn'), button('비밀번호 바꾸기', reset, 'small')));
}

function vacationCard(s, redraw) {
  const start = h('input', { type: 'date', value: s.vacationStart });
  const end = h('input', { type: 'date', value: s.vacationEnd });
  const save = () => run(async () => {
    await api('PUT', '/api/parent/settings', { vacationStart: start.value, vacationEnd: end.value });
    await redraw();
  }, '방학 기간을 저장했습니다');
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '방학 기간'),
    h('p', { class: 'hint' }, '이 기간에만 과제가 나옵니다. 둘 다 비워 두면 날마다 과제가 나옵니다.'),
    h('div', { class: 'rowline' }, field('시작하는 날', start), field('끝나는 날', end)),
    h('div', { class: 'rowline end' }, button('저장', save, 'main')));
}

function mailCard(s, redraw) {
  const to = h('textarea', { rows: 3, placeholder: '한 줄에 하나씩 적습니다', value: s.mailTo.join('\n') });
  const url = h('input', { type: 'url', maxlength: 300, value: s.relayUrl, placeholder: 'https://script.google.com/…' });
  const done = toggle('아이가 다 했다고 알리면 바로 받기', s.mailDone);
  const evening = toggle('저녁에 하루 요약 받기', s.mailEvening);
  const late = toggle('오후까지 시작하지 않으면 받기', s.mailNotstarted);
  const eveningHour = hours(s.eveningHour); const lateHour = hours(s.notstartedHour);
  const keyBox = h('input', { type: 'text', readonly: true, hidden: true, 'aria-label': '새 열쇠' });
  const copy = h('button', { class: 'btn small', type: 'button', hidden: true, onclick: () => run(async () => {
    await navigator.clipboard.writeText(keyBox.value);
  }, '열쇠를 복사했습니다') }, '열쇠 복사');
  const keyState = h('span', { class: 'hint' }, s.relayKeySet ? '열쇠가 저장되어 있습니다.' : '아직 열쇠가 없습니다.');
  const makeKey = () => run(async () => {
    if (s.relayKeySet && !window.confirm('열쇠를 새로 만들까요? 구글 발송 창구의 RELAY_KEY 값도 새 열쇠로 바꿔야 메일이 갑니다.')) return false;
    const key = newKey();
    await api('PUT', '/api/parent/settings', { relayKey: key });
    s.relayKeySet = true;
    keyBox.value = key; keyBox.hidden = false; copy.hidden = false;
    keyState.textContent = '새 열쇠를 저장했습니다. 이 화면을 벗어나면 다시 볼 수 없으니 지금 복사해 주세요.';
  });
  const save = () => run(async () => {
    await api('PUT', '/api/parent/settings', {
      mailTo: to.value.split(/[\n,]/).map((v) => v.trim()).filter(Boolean), relayUrl: url.value.trim(),
      mailDone: done.input.checked, mailEvening: evening.input.checked, mailNotstarted: late.input.checked,
      eveningHour: Number(eveningHour.value), notstartedHour: Number(lateHour.value),
    });
    await redraw();
  }, '메일 알림 설정을 저장했습니다');
  // 저장된 설정으로 시험 메일을 한 통 보낸다(고친 내용은 먼저 저장해야 반영된다).
  const WHY = {
    NO_SETUP: '받을 메일 주소, 발송 창구 주소, 열쇠를 모두 넣고 저장한 뒤 다시 눌러 주세요',
    LIMIT: '오늘 보낼 수 있는 메일 수(30통)를 넘었습니다. 내일 다시 해 주세요',
    RELAY_REFUSED: '발송 창구가 거절했습니다. 구글 쪽 RELAY_KEY 값이 이 화면에서 만든 열쇠와 같은지 확인해 주세요',
    RELAY_UNREACHABLE: '발송 창구에 연결하지 못했습니다. 발송 창구 주소를 확인해 주세요',
  };
  const sendTest = () => run(async () => {
    const r = await api('POST', '/api/parent/mail/test', {});
    if (r.sent) flash('시험 메일을 보냈습니다. 받은편지함을 확인해 주세요(스팸함도 함께)');
    else flash(WHY[r.reason] || '발송 창구가 오류를 답했습니다. 구글 쪽 배포 설정(액세스 권한: 모든 사용자)을 확인해 주세요', true);
    return false;
  });
  return h('section', { class: 'card', id: 'mail-card' },
    h('h2', { class: 'hand' }, '메일 알림'),
    h('p', { class: 'hint' }, '메일을 받으려면 구글 계정에 발송 창구를 한 번 만들어야 합니다. ',
      h('a', { href: GUIDE_URL, target: '_blank', rel: 'noopener noreferrer' }, '설정 안내서 열기')),
    field('알림 받을 메일 주소', to, '네 개까지 넣을 수 있습니다'),
    done.row,
    h('div', { class: 'rowline' }, evening.row, field('보내는 시각', eveningHour)),
    h('div', { class: 'rowline' }, late.row, field('확인하는 시각', lateHour)),
    field('발송 창구 주소', url, '구글 앱스 스크립트의 웹 앱 주소입니다'),
    h('div', { class: 'rowline' }, button(s.relayKeySet ? '열쇠 새로 만들기' : '열쇠 만들기', makeKey, 'small'), copy, keyState),
    keyBox,
    h('div', { class: 'rowline end', id: 'mail-actions' }, button('시험 메일 보내기', sendTest), button('저장', save, 'main')));
}

function passwordCard() {
  const current = h('input', { type: 'password', maxlength: 72, autocomplete: 'current-password' });
  const next = h('input', { type: 'password', maxlength: 72, autocomplete: 'new-password' });
  const save = () => run(async () => {
    await api('PUT', '/api/parent/password', { current: current.value, next: next.value });
    current.value = ''; next.value = '';
  }, '비밀번호를 바꿨습니다. 다른 기기의 부모 화면은 다시 로그인해야 합니다');
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '부모 비밀번호 바꾸기'),
    h('div', { class: 'rowline' }, field('지금 비밀번호', current), field('새 비밀번호', next, '8자 이상')),
    h('div', { class: 'rowline end' }, button('바꾸기', save)));
}

function eventsCard(events) {
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '최근 접속 기록'),
    h('p', { class: 'hint' }, '모르는 기기나 실패한 시도가 많으면 비밀번호와 가족 코드를 바꿔 주세요.'),
    h('div', { class: 'events' }, events.length === 0 ? h('div', {}, '기록이 없습니다.') : events.map((e) => h('div', { class: e.ok ? '' : 'fail' },
      `${dayLabel(e.at)} ${clockLabel(e.at)} · ${EVENT_NAME[e.kind] || e.kind}${e.subject && e.subject !== 'parent' ? `(${e.subject})` : ''} · ${e.ok ? '성공' : '실패'} · ${e.device || '기기 모름'} · ${e.ipPrefix || ''}`))));
}

export async function renderSettings(root, { logout }) {
  const draw = async () => {
    const [s, { events }] = await Promise.all([api('GET', '/api/parent/settings'), api('GET', '/api/parent/auth-events')]);
    state.kids = s.kids;
    clear(root);
    root.append(
      familyCard(s, draw),
      h('section', { class: 'card' },
        h('h2', { class: 'hand' }, '아이 계정'),
        s.kids.length === 0 ? h('p', { class: 'empty' }, '아직 가입한 아이가 없습니다.') : s.kids.map((kid) => kidRow(kid, draw))),
      vacationCard(s, draw), mailCard(s, draw), passwordCard(), eventsCard(events),
      h('div', { class: 'rowline end' }, button('로그아웃', logout)));
  };
  await run(draw);
  return null;
}
