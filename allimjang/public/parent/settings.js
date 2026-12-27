// 설정 탭: 가족 코드, 아이 계정, 방학 기간, 메일 알림, 부모 계정, 가정, 접속 기록.
import { dayLabel } from '/dom.js';
import { h, clear, api, state, run, button, field, toggle, flash, eventsCard } from './shared.js';

const EVENT_NAME = {
  kid_login: '아이 로그인', signup: '아이 가입', parent_login: '부모 로그인', apply: '가정 신청', join: '초대 코드로 들어옴', pw_reset: '비밀번호를 다시 정함', setup: '처음 설정',
};
const hours = (value) => h('select', { value }, Array.from({ length: 24 }, (_, i) => h('option', { value: i }, `${i}시`)));
const newPw = (placeholder) => h('input', { type: 'password', maxlength: 72, autocomplete: 'new-password', placeholder });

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
    if (saved.ebsAssigned) flash(`저장했습니다. EBS 강의 ${saved.ebsAssigned}개를 날마다(주말은 줄여서) 배정했습니다. EBS 탭에서 보고 바꿀 수 있습니다`);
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
    h('div', { class: 'rowline' }, field('이름', name), field('학년', grade, '지금 다니는 학년입니다. 방학에는 다음 학기 과정이 배정됩니다(겨울방학의 1학년은 2학년 1학기)')),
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

// 시험 메일이 나가지 못한 까닭
const WHY = {
  NO_ADDRESS: '받을 메일 주소를 넣고 저장한 뒤 다시 눌러 주세요',
  NO_MAILBOX: '아직 메일을 보낼 준비가 되지 않았습니다. 관리자가 관리자 화면에서 지메일을 연결해야 합니다',
  BAD_LOGIN: '지금은 메일이 나가지 않습니다. 관리자가 관리자 화면에서 지메일을 다시 연결해야 합니다',
  FAMILY_LIMIT: '오늘 우리 가정이 받을 수 있는 메일 수를 넘었습니다. 내일 다시 해 주세요',
  LIMIT: '오늘 앱 전체에서 보낼 수 있는 메일 수를 넘었습니다. 내일 다시 해 주세요',
};

function mailCard(s, redraw) {
  const count = Math.max(2, s.mailTo.length); // 옛 설정에 3개 이상 들어 있으면 모두 보여 준다
  const boxes = Array.from({ length: count }, (_, i) => h('input', { type: 'email', maxlength: 100, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: s.mailTo[i] || '' }));
  const done = toggle('아이가 다 했다고 알리면 바로 받기', s.mailDone);
  const evening = toggle('저녁에 하루 요약 받기', s.mailEvening);
  const late = toggle('그 시각까지 시작하지 않으면 받기', s.mailNotstarted);
  const eveningHour = hours(s.eveningHour); const lateHour = hours(s.notstartedHour);
  const save = () => run(async () => {
    await api('PUT', '/api/parent/settings', {
      mailTo: boxes.map((b) => b.value.trim()).filter(Boolean),
      mailDone: done.input.checked, mailEvening: evening.input.checked, mailNotstarted: late.input.checked,
      eveningHour: Number(eveningHour.value), notstartedHour: Number(lateHour.value),
    });
    await redraw();
  }, '메일 알림 설정을 저장했습니다');
  // 저장된 주소로 시험 메일을 한 통 보낸다(고친 내용은 먼저 저장해야 반영된다).
  const sendTest = () => run(async () => {
    const r = await api('POST', '/api/parent/mail/test', {});
    if (r.sent) flash('시험 메일을 보냈습니다. 받은편지함을 확인해 주세요(스팸함도 함께)');
    else flash(WHY[r.reason] || '메일을 보내지 못했습니다. 관리자에게 알려 주세요', true);
    return false;
  });
  return h('section', { class: 'card', id: 'mail-card' },
    h('h2', { class: 'hand' }, '메일 알림'),
    h('p', { class: 'hint' }, '주소만 넣으면 아이가 과제를 했는지 메일로 알려 드립니다. 아이가 적은 소감과 퀴즈 결과, 사진은 메일에 넣지 않으니 오늘 탭에서 봐 주세요.'),
    s.mailReady ? null : h('p', { class: 'callout', id: 'mail-not-ready' }, '아직 메일이 나가지 않습니다. 관리자가 관리자 화면에서 지메일을 연결하면 그때부터 받을 수 있습니다. 주소는 미리 넣어 두어도 됩니다.'),
    h('div', { class: 'rowline mails' }, boxes.map((b, i) => field(`받을 메일 주소 ${i + 1}`, b))),
    done.row,
    h('div', { class: 'rowline' }, evening.row, field('보내는 시각', eveningHour)),
    h('div', { class: 'rowline' }, late.row, field('확인하는 시각', lateHour)),
    h('div', { class: 'rowline end', id: 'mail-actions' }, button('시험 메일 보내기', sendTest), button('저장', save, 'main')));
}

// 다른 부모 한 사람. 대표 부모에게만 지우기와 임시 비밀번호가 보인다.
function parentRow(p, s, redraw) {
  const name = p.loginId || '(아이디를 아직 정하지 않음)';
  const marks = [p.isOwner ? '대표 부모' : null, p.isMe ? '나' : null].filter(Boolean).join(', ');
  const head = h('h3', {}, name, marks ? h('span', { class: 'badge' }, marks) : null);
  if (!s.isOwner || p.isMe) return h('div', { class: 'kidrow parentrow' }, head);
  const temp = newPw('8자 이상');
  const reset = () => run(async () => {
    if (!window.confirm(`${name} 계정의 비밀번호를 임시 비밀번호로 바꿀까요? 그 부모는 다시 로그인해서 새 비밀번호를 정해야 합니다.`)) return false;
    await api('POST', `/api/parent/parents/${p.id}/password`, { password: temp.value });
    await redraw();
  }, '임시 비밀번호를 정했습니다. 그 부모에게 직접 알려 주세요');
  const remove = () => run(async () => {
    if (!window.confirm(`${name} 계정을 지울까요? 그 부모는 더 들어올 수 없습니다. 아이 계정과 기록은 그대로입니다.`)) return false;
    await api('DELETE', `/api/parent/parents/${p.id}`);
    await redraw();
  }, '부모 계정을 지웠습니다');
  return h('div', { class: 'kidrow parentrow' }, head,
    h('div', { class: 'rowline' }, field('임시 비밀번호 정하기', temp, '비밀번호를 잊었을 때 씁니다')),
    h('div', { class: 'rowline end' }, button('부모 계정 지우기', remove, 'small warn'), button('임시 비밀번호로 바꾸기', reset, 'small')));
}

function parentsCard(s, redraw) {
  const current = h('input', { type: 'password', maxlength: 72, autocomplete: 'current-password' });
  const next = newPw();
  const change = () => run(async () => {
    await api('PUT', '/api/parent/password', { current: current.value, next: next.value });
    current.value = ''; next.value = '';
  }, '비밀번호를 바꿨습니다. 다른 기기에서는 다시 로그인해야 합니다');
  const invite = () => run(async () => {
    if (s.invite && !window.confirm('초대 코드를 새로 만들까요? 앞에 만든 코드는 못 쓰게 됩니다.')) return false;
    await api('POST', '/api/parent/invite', {});
    await redraw();
  }, '초대 코드를 만들었습니다');
  const live = s.invite && new Date(s.invite.expiresAt).getTime() > Date.now();
  const full = s.parents.length >= 4;
  return h('section', { class: 'card', id: 'parents-card' },
    h('h2', { class: 'hand' }, '부모 계정'),
    h('p', { class: 'hint' }, '한 가정의 부모는 4명까지입니다. 부모마다 자기 아이디로 들어오고, 보는 내용은 같습니다.'),
    s.parents.map((p) => parentRow(p, s, redraw)),
    h('div', { class: 'kidrow' },
      h('h3', {}, '다른 부모 초대하기'),
      h('p', { class: 'hint' }, full ? '부모가 4명이라 더 초대할 수 없습니다.' : '코드를 배우자에게 보내 주세요. 부모 화면의 "초대 코드로 들어오기"에 넣으면 됩니다. 한 번만 쓸 수 있습니다.'),
      live && !full ? h('p', { class: 'code hand', id: 'invite-code' }, s.invite.code) : null,
      live && !full ? h('p', { class: 'hint' }, `${dayLabel(s.invite.expiresAt)}까지 쓸 수 있습니다.`) : null,
      full ? null : h('div', { class: 'rowline end' }, button(live ? '초대 코드 새로 만들기' : '초대 코드 만들기', invite, 'small'))),
    h('div', { class: 'kidrow' },
      h('h3', {}, '내 비밀번호 바꾸기'),
      h('div', { class: 'rowline' }, field('지금 비밀번호', current), field('새 비밀번호', next, '8자 이상')),
      h('div', { class: 'rowline end' }, button('내 비밀번호 바꾸기', change, 'small'))));
}

function homeCard(s, redraw, leave) {
  const name = h('input', { type: 'text', maxlength: 20, value: s.familyName });
  const save = () => run(async () => {
    await api('PUT', '/api/parent/family', { name: name.value });
    await redraw();
  }, '가정 이름을 바꿨습니다');
  const remove = () => run(async () => {
    if (!window.confirm('우리 가정을 지울까요? 부모와 아이 계정, 과제, 기록, 사진이 모두 지워지고 되돌릴 수 없습니다.')) return false;
    const typed = window.prompt(`정말 지우려면 가정 이름 "${s.familyName}"을 그대로 적어 주세요.`);
    if (typed === null) return false;
    await api('POST', '/api/parent/family/delete', { name: typed });
    await leave();
    return false;
  });
  return h('section', { class: 'card', id: 'home-card' },
    h('h2', { class: 'hand' }, '우리 가정'),
    h('div', { class: 'rowline' }, field('가정 이름', name, '관리자의 가정 목록에 보이는 이름입니다')),
    h('div', { class: 'rowline end' },
      s.isOwner ? button('우리 가정 지우기', remove, 'small warn') : null,
      button('가정 이름 저장', save, 'small')));
}

export async function renderSettings(root, { logout, leave }) {
  const draw = async () => {
    const [s, { events }] = await Promise.all([api('GET', '/api/parent/settings'), api('GET', '/api/parent/auth-events')]);
    state.kids = s.kids;
    clear(root);
    root.append(
      familyCard(s, draw),
      h('section', { class: 'card' },
        h('h2', { class: 'hand' }, '아이 계정'),
        s.kids.length === 0 ? h('p', { class: 'empty' }, '아직 가입한 아이가 없습니다.') : s.kids.map((kid) => kidRow(kid, draw))),
      vacationCard(s, draw), mailCard(s, draw), parentsCard(s, draw), homeCard(s, draw, leave),
      eventsCard(events, EVENT_NAME, '우리 가정의 기록만 보입니다. 모르는 기기나 실패한 시도가 많으면 비밀번호와 가족 코드를 바꿔 주세요.', ['parent']),
      h('div', { class: 'rowline end' }, button('로그아웃', logout)));
  };
  await run(draw);
  return null;
}
