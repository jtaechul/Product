// 방학 알림장 아이 화면. 로그인 → (처음이면 학년) → 오늘의 알림장.
// 사용자 글자는 모두 dom.js의 h()로 textContent에 넣는다.
import { api, upload } from '/api.js';
import { h, clear, possessive, weekdayName, lessonLeave, lessonReturn, lessonSeconds, lessonIsAway, watchLabel } from '/dom.js';
import { sproutStage, sproutMood, sproutDeco, mountSprout } from '/sprout.js';
import { shrinkImage } from '/shrink.js';
import { faceNode, ringNode } from '/faces.js';
import { doorkeeper } from '/door.js';
import { appleDevice, gateTicket } from '/gate.js';
import { questionTicket, resultTicket } from '/quiz.js';

const app = document.getElementById('app');
const EASY_NOTES = [{ text: '재미있었어요', face: 'fun' }, { text: '보통이에요', face: 'soso' }, { text: '어려웠어요', face: 'hard' }];

// 표정 그림이 든 소감 단추. pressed 를 주면 골랐는지를 함께 알린다.
function faceButton(note, busy, onclick, pressed = null) {
  const face = h('span', { class: 'face-art' }, faceNode(note.face));
  return h('button', { class: 'btn face', type: 'button', disabled: busy, 'aria-pressed': pressed == null ? null : String(pressed), onclick }, face, h('span', {}, note.text));
}
const EBS_PREFIX = 'https://primary.ebs.co.kr/';
const LESSON_KEY = 'allimjang-ebs-lessons'; // 오늘 EBS 강의를 보러 나갔다 온 기록(이 기기에만 둔다)

// 저장소를 못 쓰는 기기(사생활 보호 모드 등)에서는 화면이 떠 있는 동안만 기억한다.
let lessonFallback = null;
function readLessonLog() {
  try { return localStorage.getItem(LESSON_KEY) ?? lessonFallback; } catch { return lessonFallback; }
}
function writeLessonLog(next) {
  lessonFallback = next;
  try { localStorage.setItem(LESSON_KEY, next); } catch { /* 위의 임시 기억을 쓴다 */ }
}
const isLecture = (item) => item.kind === 'ebs' && typeof item.link === 'string' && item.link.startsWith(EBS_PREFIX);
// 강의를 보고 온 시간(초). 한 번도 보러 나가지 않았으면 null.
const watchedSec = (item) => lessonSeconds(readLessonLog(), state.day.date, item.id, Date.now());
function leaveForLesson(item) {
  writeLessonLog(lessonLeave(readLessonLog(), state.day.date, item.id, Date.now()));
  door.cheer = false;
  setTimeout(render, 0); // 누른 링크가 열린 다음에 화면을 고친다
}
// 다시 이 화면으로 돌아왔을 때: 나가 있던 시간을 더해 둔다.
function settleLessons() {
  if (state.day) writeLessonLog(lessonReturn(readLessonLog(), state.day.date, Date.now()));
}

const state = {
  screen: 'loading', // login | signup | grade | notebook | closed
  me: null,
  day: null,
  openId: null, // 펼쳐진 과제
  lessonId: null, // 수업 입장권을 펴 둔 EBS 과제
  quiz: null, // 풀고 있는 강의 퀴즈: { data: 서버가 준 문제와 답, at: 보고 있는 문제, picked: 답을 기다리는 보기, fresh: 방금 푼 문제, note: 고른 소감 }
  gate: null, // 아이가 단추를 눌러 연 EBS 안내(gate.js 의 kind)
  busyId: null, // 서버 답을 기다리는 과제
  freshId: null, // 방금 도장이 찍힌 과제(도장 찍히는 움직임)
  errors: {}, // 과제별 안내
  drafts: {}, // 쓰던 소감
  notice: '',
  reporting: false,
};

function characterBox(options, hop = false, extraClass = '') {
  const box = h('div', { class: `character ${extraClass}`.trim() });
  mountSprout(box, options, hop);
  return box;
}

function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'hand' }, label), input, hint ? h('small', {}, hint) : null);
}

// ───────── 로그인·가입 ─────────

function authScreen({ title, lead, fields, submitLabel, onSubmit, switchLabel, onSwitch, error }) {
  const errBox = h('p', { class: 'err', role: 'alert', hidden: !error }, error || '');
  const submit = h('button', { class: 'btn main wide', type: 'submit' }, submitLabel);
  const form = h('form', { class: 'sheet card', novalidate: true },
    h('div', { class: 'hero' }, characterBox({ stage: 2, mood: 'work' }), h('h2', { class: 'hand' }, title)),
    lead ? h('p', {}, lead) : null,
    ...fields,
    errBox,
    submit,
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    errBox.hidden = true;
    try {
      await onSubmit(new FormData(form));
    } catch (e) {
      errBox.textContent = e.message || '잠시 후 다시 해 주세요';
      errBox.hidden = false;
      submit.disabled = false;
    }
  });
  app.classList.remove('wide');
  clear(app).append(
    h('div', { class: 'head' }, h('div', { class: 'head-left' }, h('h1', { class: 'hand' }, '방학 알림장'))),
    form,
    h('button', { class: 'linkish', type: 'button', onclick: onSwitch }, switchLabel),
    h('div', { class: 'foot' }, h('a', { class: 'linkish', href: '/parent/' }, '부모님 화면으로')),
  );
}

function showLogin() {
  state.screen = 'login';
  closeTicket();
  authScreen({
    title: '들어가기',
    fields: [
      field('아이디', h('input', { name: 'loginId', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true })),
      field('비밀번호', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    ],
    submitLabel: '알림장 펴기',
    onSubmit: async (data) => {
      state.me = await api('POST', '/api/kid/login', { loginId: data.get('loginId'), password: data.get('password') });
      await afterLogin();
    },
    switchLabel: '처음 왔어요 (가입하기)',
    onSwitch: showSignup,
  });
}

function showSignup() {
  state.screen = 'signup';
  authScreen({
    title: '처음 만들기',
    lead: '부모님과 같이 적어 주세요. 한 번만 하면 돼요.',
    fields: [
      field('이름', h('input', { name: 'name', maxlength: 20, autocomplete: 'off', required: true }), '알림장에 적힐 이름이에요'),
      field('아이디', h('input', { name: 'loginId', maxlength: 20, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true }),
        '영어 소문자와 숫자로 3글자 이상'),
      field('비밀번호', h('input', { name: 'password', type: 'password', autocomplete: 'new-password', required: true }), '4글자 이상'),
      field('비밀번호 한 번 더', h('input', { name: 'password2', type: 'password', autocomplete: 'new-password', required: true }), '위와 똑같이 적어 주세요'),
      field('가족 코드', h('input', { name: 'familyCode', maxlength: 6, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', required: true }),
        '부모님 화면의 설정에 있는 6글자예요'),
    ],
    submitLabel: '가입하기',
    onSubmit: async (data) => {
      if (data.get('password') !== data.get('password2')) throw new Error('비밀번호 두 칸이 서로 달라요. 똑같이 다시 적어 주세요');
      state.me = await api('POST', '/api/kid/signup', {
        name: data.get('name'), loginId: data.get('loginId'), password: data.get('password'), familyCode: data.get('familyCode'),
      });
      await afterLogin();
    },
    switchLabel: '아이디가 있어요 (들어가기)',
    onSwitch: showLogin,
  });
}

// 로그인이 풀렸거나 가정이 멈춘 상태면 알맞은 화면으로 보내고 true를 돌려준다.
function sentAway(e) {
  if (e.code === 'LOGIN_REQUIRED') { showLogin(); return true; }
  if (e.code === 'FAMILY_CLOSED') { showClosed(); return true; }
  return false;
}

// 관리자가 가정을 멈춰 두었을 때
function showClosed() {
  state.screen = 'closed';
  closeTicket();
  app.classList.remove('wide');
  clear(app).append(
    h('div', { class: 'head' }, h('div', { class: 'head-left' }, h('h1', { class: 'hand' }, '방학 알림장'))),
    h('div', { class: 'sheet rest-card', id: 'closed' },
      characterBox({ stage: 2, mood: 'sleep' }, false, 'big'),
      h('h2', { class: 'hand' }, '지금은 쓸 수 없어요'),
      h('p', {}, '새싹이가 잠깐 쉬고 있어요. 부모님께 말씀드려 주세요.'),
      h('button', { class: 'btn main', type: 'button', onclick: start }, '다시 열기')),
    h('div', { class: 'foot' }, h('button', { class: 'linkish', type: 'button', onclick: logout }, '로그아웃')),
  );
}

async function afterLogin() {
  if (state.me.grade == null) showGrade();
  else await loadToday();
}

// ───────── 학년 고르기 ─────────

function showGrade(picked = null, error = '') {
  state.screen = 'grade';
  const go = h('button', { class: 'btn main wide', type: 'button', disabled: picked == null }, picked == null ? '학년을 골라 주세요' : `${picked}학년으로 시작하기`);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      state.me = await api('POST', '/api/kid/grade', { grade: picked });
      await loadToday();
    } catch (e) {
      if (e.code === 'GRADE_SET') { state.me = await api('GET', '/api/kid/me'); await loadToday(); return; }
      showGrade(picked, e.message);
    }
  });
  app.classList.remove('wide');
  clear(app).append(
    h('div', { class: 'head' }, h('div', { class: 'head-left' }, h('h1', { class: 'hand' }, `${possessive(state.me.name)} 알림장`))),
    h('div', { class: 'sheet card' },
      h('h2', { class: 'hand' }, '몇 학년인가요?'),
      h('p', {}, '지금 다니는 학년을 골라요. 방학 동안에는 다음 학기 공부를 미리 해요. 한 번 정하면 부모님만 바꿀 수 있어요.'),
      h('div', { class: 'grades' }, [1, 2, 3, 4, 5, 6].map((g) => h('button', {
        class: 'grade hand', type: 'button', 'aria-pressed': String(g === picked), onclick: () => showGrade(g),
      }, `${g}학년`))),
      error ? h('p', { class: 'err', role: 'alert' }, error) : null,
      go,
    ),
  );
}

// ───────── 알림장 ─────────

async function loadToday(hop = false) {
  state.day = await api('GET', '/api/kid/today');
  state.me = { name: state.day.name, grade: state.day.grade };
  if (state.day.grade == null) { showGrade(); return; }
  state.screen = 'notebook';
  render(hop);
}

function howText(item, grade) {
  const easy = grade != null && grade <= 2;
  if (item.done) {
    if (item.note) return `소감: ${item.note}`;
    if (item.quiz && item.quiz.solved === item.quiz.total) return '강의를 보고 퀴즈도 풀었어요'; // 부모가 대신 찍었으면 안 풀었을 수 있다
    if (item.hasPhoto) return '사진을 올렸어요';
    return '끝냈어요';
  }
  if (item.quiz) return item.quiz.solved > 0 ? '퀴즈를 마저 풀고 도장을 찍어요' : 'EBS 강의를 보고 짧은 퀴즈를 풀어요';
  if (item.kind === 'ebs') return easy ? 'EBS 강의를 보고 어땠는지 골라요' : 'EBS 강의를 보고 한 줄 소감을 써요';
  if (item.proof === 'note') return easy ? '다 하고 어땠는지 골라요' : '다 하고 한 줄 소감을 써요';
  if (item.proof === 'photo') return '다 한 것을 사진으로 찍어요';
  return '다 하면 눌러요';
}

// 과제 하나에 대한 서버 요청을 보내고, 끝나면 오늘 화면을 다시 불러온다. 도장은 서버가 성공을 답한 뒤에만 찍힌다.
async function act(item, work) {
  if (state.busyId != null) return;
  state.busyId = item.id;
  state.errors[item.id] = '';
  render();
  let hop = false;
  try {
    const wasDone = item.done;
    await work();
    state.openId = null;
    closeTicket();
    delete state.drafts[item.id];
    state.freshId = wasDone ? null : item.id;
    hop = !wasDone;
    state.busyId = null;
    await loadToday(hop);
    state.freshId = null;
    return;
  } catch (e) {
    await failed(item, e);
  }
}

// 오늘 목록이 달라져서 실패한 경우의 안내(없으면 서버가 준 말을 쓴다)
const MOVED = { DAY_CHANGED: '날짜가 바뀌어서 오늘 알림장을 새로 폈어요.', NOT_FOUND: '오늘 과제가 바뀌어서 알림장을 새로 폈어요.', DAY_LOCKED: '' };

// 과제에 대한 요청이 실패했을 때: 오늘 목록이 달라진 것이면 알림장을 새로 펴고, 아니면 그 자리에 안내를 보여 준다.
async function failed(item, e) {
  state.busyId = null;
  if (sentAway(e)) return;
  if (Object.hasOwn(MOVED, e.code)) {
    state.openId = null;
    closeTicket();
    state.notice = MOVED[e.code] || e.message;
    try { await loadToday(); } catch { renderNotebook(); }
    return;
  }
  state.errors[item.id] = e.message || '잠시 후 다시 눌러 주세요';
  render();
}

const done = (item, note) => act(item, () => {
  const awaySec = isLecture(item) ? watchedSec(item) : null;
  return api('POST', `/api/kid/items/${item.id}/done`, { date: state.day.date, note, ...(awaySec == null ? {} : { awaySec }) });
});
const undo = (item) => act(item, () => api('POST', `/api/kid/items/${item.id}/undo`, { date: state.day.date }));

async function sendPhoto(item, file) {
  if (!file) return;
  await act(item, async () => {
    let blob;
    try { blob = await shrinkImage(file); } catch { throw new Error('사진을 다시 골라 주세요'); }
    await upload(`/api/kid/items/${item.id}/photo?date=${state.day.date}`, blob);
  });
}

function onTask(item) {
  if (state.busyId != null) return;
  state.notice = '';
  if (!item.done && item.proof === 'check' && item.kind !== 'ebs') { done(item); return; }
  if (!item.done && isLecture(item)) {
    Object.assign(state, { openId: null, lessonId: item.id, gate: null, quiz: null });
    door.look(item.link);
    render();
    window.scrollTo(0, 0);
    return;
  }
  state.openId = state.openId === item.id ? null : item.id;
  renderNotebook();
}

function fileButton(label, item, camera) {
  const input = h('input', { type: 'file', accept: 'image/*', capture: camera ? 'environment' : null });
  input.addEventListener('change', () => sendPhoto(item, input.files && input.files[0]));
  return h('label', { class: `btn file ${camera ? 'main' : ''}`.trim() }, label, input);
}

// 도장을 찍는 칸: 사진 단추, 표정 단추 세 개(1~2학년), 또는 한 줄 소감과 도장 단추.
function proofParts(item, grade, busy) {
  const parts = [];
  if (item.proof === 'photo') {
    parts.push(h('p', {}, busy ? '사진을 올리는 중이에요. 잠깐만 기다려요.' : '다 한 것이 잘 보이게 찍어 주세요.'));
    if (!busy) parts.push(h('div', { class: 'choices' }, fileButton('사진 찍기', item, true), fileButton('사진첩에서 고르기', item, false)));
  } else if (grade != null && grade <= 2) {
    parts.push(h('p', {}, '어땠나요? 하나를 누르면 도장이 찍혀요.'));
    parts.push(h('div', { class: 'choices faces' }, EASY_NOTES.map((note) => faceButton(note, busy, () => done(item, note.text)))));
  } else {
    const area = h('textarea', { maxlength: 200, rows: 2, placeholder: '무엇을 배웠는지, 어땠는지 한 줄로 써요' });
    area.value = state.drafts[item.id] || '';
    area.addEventListener('input', () => { state.drafts[item.id] = area.value; });
    parts.push(field('한 줄 소감', area));
    parts.push(h('button', { class: 'btn main wide', type: 'button', disabled: busy, onclick: () => done(item, area.value) }, '도장 찍기'));
  }
  return parts;
}

function panelFor(item, grade) {
  const busy = state.busyId === item.id;
  if (item.done) {
    return h('div', { class: 'panel' },
      h('p', {}, '도장을 지울까요? 지우면 다시 해야 해요.'),
      h('div', { class: 'choices' },
        h('button', { class: 'btn', type: 'button', disabled: busy, onclick: () => undo(item) }, '도장 지우기'),
        h('button', { class: 'btn main', type: 'button', onclick: () => { state.openId = null; renderNotebook(); } }, '그대로 두기')),
    );
  }
  return h('div', { class: 'panel' }, proofParts(item, grade, busy));
}

// ───────── 수업 입장권(EBS 강의 한 편) ─────────

const lessonItem = () => (state.day && state.lessonId != null ? state.day.items.find((i) => i.id === state.lessonId && !i.done && isLecture(i)) : null) || null;

function closeTicket() {
  state.lessonId = null;
  state.quiz = null;
}
function closeLesson() {
  closeTicket();
  render();
}
// 보고 온 강의이거나, 이미 퀴즈를 연 적이 있으면(다른 기기에서 보고 왔거나 과제가 다시 짜인 때) 입장권을 보여 준다.
const started = (item) => watchedSec(item) != null || (!!item.quiz && item.quiz.opened);

// 강의를 열기 전에 이 기기에서 EBS가 열리는지 본다. 막힌 채로 열면 하얀 "Forbidden" 화면만 나오기 때문이다(door.js).
const countDoor = (result) => { api('POST', '/api/kid/door', { result }).catch(() => {}); };
const door = doorkeeper({ onChange: paintDoor, tell: countDoor, awake: () => document.visibilityState === 'visible' && !!lessonItem() && !state.quiz });

// 입장권 자리에 보여 줄 안내. 보고 온 강의는 막혀 있어도 입장권을 그대로 두어 도장을 찍을 수 있게 한다.
function gateOf(item) {
  if (state.gate) return state.gate;
  return door.kind && door.kind !== 'open' && !started(item) ? door.kind : null;
}
function openGate(kind) {
  state.gate = kind;
  render();
  window.scrollTo(0, 0);
}

// 문 상태가 바뀌었을 때. 입장권이 그대로면 단추만 바꾼다(소감을 쓰던 칸이 지워지지 않게).
function paintDoor(pressed) {
  const item = lessonItem();
  if (!item || state.quiz) return;
  if (state.gate && (pressed || door.cheer)) state.gate = door.kind === 'open' ? null : door.kind; // 스스로 연 안내는 저절로 한 확인으로 닫지 않는다
  const go = document.querySelector('#ticket .t-go');
  if (go && !gateOf(item)) go.replaceWith(goButton(item)); else render();
}

function goButton(item) {
  const label = watchedSec(item) == null ? '강의 보러 가기' : '강의 다시 보기';
  if (door.kind === 'open') return h('a', { class: 't-go', href: item.link, target: '_blank', rel: 'noopener noreferrer', onclick: () => leaveForLesson(item) }, label);
  if (door.kind === null) return h('button', { class: 't-go', type: 'button', disabled: true, 'aria-busy': 'true' }, label);
  return h('button', { class: 't-go', type: 'button', onclick: () => openGate(door.kind) }, label);
}

// 하얀 화면이 나왔다고 눌렀을 때: 애플 기기면 비공개 릴레이 설정을, 그 밖이면 기다리는 방법을 알려 준다.
function whiteScreen() {
  countDoor('reported');
  openGate(appleDevice() ? 'relay' : 'help');
}

function lessonGate(item, kind) {
  const device = appleDevice();
  const forced = () => { countDoor('forced'); state.gate = null; leaveForLesson(item); };
  return gateTicket({
    kind, device, busy: door.busy,
    kicker: [item.subject, '수업', item.lecture && item.lecture.no].filter(Boolean).join(' '),
    character: characterBox({ stage: 3, mood: kind === 'relay' ? 'work' : 'sleep' }, false, 't-who'),
    note: door.note || (kind === 'relay' && door.kind !== 'relay' ? '이미 꺼져 있으면 조금 기다렸다가 다시 눌러요.' : ''),
    onRetry: () => door.retry(),
    forceLink: (label) => h('a', { class: 'linkish', href: item.link, target: '_blank', rel: 'noopener noreferrer', onclick: forced }, label),
    onGuide: kind === 'shut' && device ? () => openGate('relay') : null,
  });
}

// 입장권의 오른쪽 조각. 보러 나가기 전에는 도장 찍는 곳만, 다녀온 뒤에는 보고 온 시간과 도장 찍는 칸이 나온다.
function ticketStub(item, grade) {
  const busy = state.busyId === item.id;
  const sec = watchedSec(item);
  const error = state.errors[item.id];
  if (!started(item)) {
    return h('div', { class: 't-stub wait' },
      h('span', { class: 't-ring' }, ringNode()),
      h('p', { class: 't-spot hand' }, '도장 찍는 곳'),
      h('p', { class: 't-small' }, item.quiz ? `다 보고 돌아오면 짧은 퀴즈 ${item.quiz.total}문제를 풀고 도장을 찍어요` : '다 보고 돌아오면 여기에 도장을 찍어요'));
  }
  const away = lessonIsAway(readLessonLog(), state.day.date, item.id);
  const parts = [h('p', { class: 't-spot hand' }, item.quiz ? '퀴즈 풀고 도장 찍기' : '도장 찍는 곳')];
  if (sec != null && !away) {
    parts.push(h('p', { class: 't-time' }, h('span', {}, '보고 온 시간'), h('b', { class: 'hand' }, watchLabel(sec))));
    if (sec < 60) parts.push(h('p', { class: 't-small' }, '금방 돌아왔네요. 강의를 끝까지 보고 와요.'));
  }
  parts.push(...(item.quiz ? quizDoor(item, busy) : proofParts(item, grade, busy)));
  if (error) parts.push(h('p', { class: 'err', role: 'alert' }, error));
  return h('div', { class: 't-stub' }, parts);
}

// ───────── 강의 뒤 퀴즈 ─────────

const quizHead = (item) => [item.subject, item.lecture && item.lecture.no, '퀴즈'].filter(Boolean).join(' ');

// 입장권에서 퀴즈로 들어가는 칸
function quizDoor(item, busy) {
  const { total, solved } = item.quiz;
  const say = solved === 0 ? `강의를 다 봤으면 짧은 퀴즈 ${total}문제를 풀어요. 틀려도 괜찮아요.`
    : solved < total ? `${total}문제 중 ${solved}문제를 풀었어요. 이어서 풀어요.` : '퀴즈를 다 풀었어요. 이제 도장을 찍어요.';
  const label = solved === 0 ? '퀴즈 풀기' : solved < total ? '퀴즈 이어서 풀기' : '도장 찍으러 가기';
  return [h('p', {}, say), h('button', { class: 't-go', type: 'button', disabled: busy, 'aria-busy': busy ? 'true' : null, onclick: () => openQuiz(item) }, busy ? '문제를 펴는 중' : label)];
}

// 퀴즈 요청을 보내고 서버가 준 문제와 답을 돌려준다. 실패하면 안내를 보여 주고 null.
async function askQuiz(item, answer = {}) {
  if (state.busyId != null) return null;
  state.busyId = item.id;
  state.errors[item.id] = '';
  render();
  try {
    const data = await api('POST', `/api/kid/items/${item.id}/quiz`, { date: state.day.date, ...answer });
    state.busyId = null;
    item.quiz = { total: data.total, solved: data.solved, opened: true };
    return data;
  } catch (e) {
    if (state.quiz) state.quiz.picked = null;
    await failed(item, e);
    return null;
  }
}

// 퀴즈의 단추는 화면이 바뀐 뒤 0.5초 동안 받지 않는다. 처음 고른 답이 끝까지 남으므로,
// 두 번 두드린 손가락이 새 화면의 같은 자리에 온 답 단추까지 누르면 안 된다.
const CALM_MS = 500;
const calm = (fn) => (...args) => { if (performance.now() - state.quiz.since >= CALM_MS) fn(...args); };

// 새 문제나 결과를 처음부터 보이게 하고, 화면 읽기 프로그램이 문제부터 읽게 한다.
function turnTo(at) {
  Object.assign(state.quiz, { at, fresh: null, since: performance.now() });
  render();
  window.scrollTo(0, 0);
  document.getElementById('q-ask').focus({ preventScroll: true });
}

async function openQuiz(item) {
  const data = await askQuiz(item);
  if (!data) return;
  state.quiz = { data, at: 0, picked: null, fresh: null, note: null };
  turnTo(data.solved);
}

async function pickAnswer(item, pick) {
  const { quiz } = state;
  if (state.busyId != null) return;
  quiz.picked = pick;
  const data = await askQuiz(item, { no: quiz.at, pick });
  if (!data) return;
  Object.assign(quiz, { data, picked: null, fresh: quiz.at, since: performance.now() });
  render();
  const next = document.getElementById('q-next');
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// 퀴즈를 푼 강의의 소감은 안 써도 된다.
function quizNote(item, grade, busy) {
  if (grade != null && grade <= 2) {
    const choose = (text) => { state.quiz.note = state.quiz.note === text ? null : text; render(); };
    return h('div', { class: 'q-note' }, h('p', {}, '강의는 어땠나요? 안 골라도 돼요.'),
      h('div', { class: 'choices faces' }, EASY_NOTES.map((note) => faceButton(note, busy, () => choose(note.text), state.quiz.note === note.text))));
  }
  const area = h('textarea', { maxlength: 200, rows: 2, placeholder: '안 써도 돼요' });
  area.value = state.drafts[item.id] || '';
  area.addEventListener('input', () => { state.drafts[item.id] = area.value; });
  return field('한 줄 소감', area);
}

function renderQuiz() {
  const item = lessonItem();
  const { quiz, day } = state;
  const { data, at } = quiz;
  const busy = state.busyId === item.id;
  const shared = { head: quizHead(item), data, busy, error: state.errors[item.id] };
  const last = data.questions[at];
  const cheer = !last || (last.pick !== undefined && last.pick === last.answer);
  const who = characterBox({ stage: last ? 3 : 4, mood: cheer ? 'happy' : 'work' }, false, 't-who');
  app.classList.add('wide');
  clear(app).append(
    h('div', { class: 'lesson-top' }, h('button', { class: 'btn back hand', type: 'button', disabled: busy, onclick: closeLesson }, '알림장으로')),
    last ? questionTicket({ ...shared, at, picked: quiz.picked, fresh: quiz.fresh, who, onPick: calm((i) => pickAnswer(item, i)), onNext: calm(() => turnTo(at + 1)) })
      : resultTicket({ ...shared, who, note: quizNote(item, day.grade, busy), onStamp: calm(() => done(item, day.grade <= 2 ? quiz.note : state.drafts[item.id])) }),
  );
}

function renderLesson() {
  const item = lessonItem();
  const { day } = state;
  const gate = gateOf(item);
  const top = h('div', { class: 'lesson-top' }, h('button', { class: 'btn back hand', type: 'button', disabled: state.busyId != null, onclick: closeLesson }, '알림장으로'));
  app.classList.add('wide');
  if (gate) { clear(app).append(top, lessonGate(item, gate)); return; }

  const lecture = item.lecture || { course: item.title, no: '', teacher: '', parts: [] };
  const find = lecture.parts.map((p) => p.find).join(', ') || lecture.no;
  const names = lecture.parts.filter((p) => p.name);
  const fields = [h('span', {}, h('b', {}, '강좌'), lecture.course)];
  if (lecture.teacher) fields.push(h('span', {}, h('b', {}, '선생님'), `${lecture.teacher} 선생님`));

  const body = h('div', { class: 't-body' },
    h('p', { class: 't-kind' }, item.subject ? `오늘의 ${item.subject} 수업 입장권` : '오늘의 수업 입장권'),
    h('p', { class: (lecture.no || item.title).length > 3 ? 't-num long' : 't-num' }, lecture.no || item.title),
    names.length ? h('div', { class: 't-names' }, names.map((p) => h('p', {}, names.length > 1 ? `${p.find} ${p.name}` : p.name))) : null,
    h('div', { class: 't-fields' }, fields),
    characterBox({ stage: 3, mood: 'happy' }, false, 't-who'),
    goButton(item),
  );
  const parts = [top];
  if (door.cheer) parts.push(h('p', { class: 'notice', role: 'status' }, 'EBS 문이 열렸어요. 이제 강의를 볼 수 있어요.'));
  clear(app).append(
    ...parts,
    h('div', { class: 'ticket', id: 'ticket' }, body, ticketStub(item, day.grade)),
    h('p', { class: 't-tip' }, 'EBS가 열리면 목록에서 ', h('b', {}, find), '을 눌러요.'),
    h('p', { class: 't-help' }, 'EBS에 로그인해야 강의를 볼 수 있어요.'),
    h('button', { class: 'linkish t-white', type: 'button', onclick: whiteScreen }, '하얀 화면에 영어만 나와요'),
  );
}

// 지금 보여 줄 화면을 그린다: 입장권을 펴 둔 과제가 아직 남아 있으면 입장권(퀴즈를 폈으면 퀴즈 표), 아니면 알림장.
function render(hop = false) {
  if (lessonItem()) { if (state.quiz) renderQuiz(); else renderLesson(); return; }
  closeTicket();
  renderNotebook(hop);
}

function taskRow(item, grade, locked) {
  const open = state.openId === item.id;
  const busy = state.busyId === item.id;
  const expandable = item.done ? !locked : !(item.proof === 'check' && item.kind !== 'ebs');
  const button = h('button', {
    class: 'task', type: 'button', 'aria-pressed': String(item.done), 'aria-busy': busy ? 'true' : null,
    'aria-expanded': expandable ? String(open) : null, disabled: locked || (state.busyId != null && !busy),
    onclick: () => onTask(item),
  },
    h('span', { class: 'tag hand', dataset: { s: item.subject || '' } }, item.subject || '할 일'),
    h('span', { class: 'words' }, h('span', { class: 'title hand' }, item.title), h('span', { class: 'how' }, howText(item, grade))),
    item.done && item.hasPhoto ? h('img', { class: 'thumb', src: `/api/photo/${item.id}`, alt: '올린 사진', loading: 'lazy' }) : null,
    h('span', { class: 'mark hand' }, item.done ? '참 잘\n했어요' : '도장'),
  );
  const error = state.errors[item.id];
  return h('div', { class: `row ${state.freshId === item.id ? 'fresh' : ''}`.trim() },
    button,
    open && !locked ? panelFor(item, grade) : null,
    error ? h('p', { class: 'err', role: 'alert' }, error) : null,
  );
}

function streakBox(streak, allDone, hasTasks) {
  const days = streak.recent.map((d) => {
    const isToday = d === streak.recent[streak.recent.length - 1];
    const label = d.state === 'rest' && !isToday ? '쉼' : isToday && d.state !== 'full' ? '오늘' : weekdayName(d.date);
    return h('span', { class: `day ${d.state}` }, label);
  });
  let text;
  if (streak.count === 0) text = hasTasks ? '오늘 과제를 다 끝내면 연속 도장이 시작돼요.' : '과제가 있는 날에 다 끝내면 연속 도장이 시작돼요.';
  else if (allDone) text = `도장을 ${streak.count}일째 이어서 모았어요. 참 잘했어요.`;
  else if (hasTasks) text = `도장을 ${streak.count}일 이어서 모았어요. 오늘도 다 모으면 ${streak.count + 1}일째예요.`;
  else text = `도장을 ${streak.count}일 이어서 모았어요.`;
  return h('div', { class: 'streak' }, h('div', { class: 'days hand' }, days), h('p', {}, text));
}

async function report() {
  if (state.reporting) return;
  state.reporting = true;
  state.notice = '';
  renderNotebook();
  try {
    await api('POST', '/api/kid/report', { date: state.day.date });
    state.reporting = false;
    await loadToday(true);
  } catch (e) {
    state.reporting = false;
    if (sentAway(e)) return;
    state.notice = e.code === 'DAY_CHANGED' ? '날짜가 바뀌어서 오늘 알림장을 새로 폈어요.' : e.message;
    try { await loadToday(); } catch { renderNotebook(); }
  }
}

async function logout() {
  try { await api('POST', '/api/kid/logout'); } catch { /* 연결이 안 돼도 로그인 화면으로 */ }
  state.day = null; state.me = null;
  showLogin();
}

function renderNotebook(hop = false) {
  const { day } = state;
  app.classList.remove('wide');
  const total = day.items.length;
  const doneCount = day.items.filter((i) => i.done).length;
  const allDone = total > 0 && doneCount === total;
  const reported = day.status === 'reported';
  const sprout = {
    stage: sproutStage(doneCount, total), mood: sproutMood(doneCount, total), sent: reported, deco: sproutDeco(day.streak.count),
  };

  const head = h('div', { class: 'head' },
    h('div', { class: 'head-left' },
      h('div', { class: 'meta' },
        h('p', { class: 'date' }, day.label),
        total > 0 ? h('p', { class: 'count hand' }, `도장 ${doneCount} / ${total}`) : null),
      h('h1', { class: 'hand' }, `${possessive(day.name)} 알림장`)),
    total > 0 ? characterBox(sprout, hop) : null,
  );

  const parts = [head];
  if (state.notice) parts.push(h('p', { class: 'notice', role: 'status' }, state.notice));

  if (total === 0) {
    parts.push(h('div', { class: 'sheet rest-card' },
      characterBox({ ...sprout, stage: 3, mood: 'sleep' }, false, 'big'),
      h('h2', { class: 'hand' }, '오늘은 쉬는 날이에요'),
      h('p', {}, '오늘은 과제가 없어요. 푹 쉬고 다음에 만나요.')));
  } else {
    parts.push(h('div', { class: 'sheet', id: 'tasks' }, day.items.map((item) => taskRow(item, day.grade, reported))));
  }

  parts.push(streakBox(day.streak, allDone, total > 0));

  if (total > 0) {
    if (reported) parts.push(h('p', { class: 'sent hand', role: 'status' }, '엄마 아빠에게 알렸어요'));
    else if (allDone) {
      parts.push(h('button', { class: 'report hand', type: 'button', id: 'report', disabled: state.reporting, onclick: report },
        state.reporting ? '알리는 중이에요' : '엄마 아빠에게 다 했다고 알리기'));
    } else {
      parts.push(h('p', { class: 'left', id: 'left' }, `남은 과제 ${total - doneCount}개를 끝내면 엄마 아빠에게 알릴 수 있어요`));
    }
  }
  parts.push(h('div', { class: 'foot' }, h('button', { class: 'linkish', type: 'button', onclick: logout }, '로그아웃')));

  // 펼친 칸에서 글을 쓰던 중이면 다시 그린 뒤에도 그 칸에 머문다.
  const hadFocus = document.activeElement && document.activeElement.tagName === 'TEXTAREA';
  clear(app).append(...parts);
  if (hadFocus) { const area = app.querySelector('textarea'); if (area) area.focus(); }
}

// 화면을 다시 볼 때: EBS에 다녀온 시간을 더해 두고, 알림장이면 최신 상태로 바꾼다(다음 날 아침, 부모가 과제를 고친 뒤).
function onReturn() {
  if (document.visibilityState !== 'visible' || state.screen !== 'notebook') return;
  settleLessons();
  if (state.busyId != null || state.reporting) return;
  if (state.quiz) return; // 풀던 문제를 그대로 둔다
  const lesson = lessonItem();
  if (lesson) {
    door.look(lesson.link);
    render();
    document.querySelector('#ticket .t-stub')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); // 좁은 화면에서는 도장 찍는 곳이 아래에 있다
    return;
  }
  if (state.openId != null) return;
  loadToday().catch(sentAway);
}
document.addEventListener('visibilitychange', onReturn);
window.addEventListener('pageshow', (event) => { if (event.persisted) onReturn(); });
window.addEventListener('online', () => { const lesson = lessonItem(); if (lesson && door.kind === 'offline') door.look(lesson.link); });

async function start() {
  try {
    state.me = await api('GET', '/api/kid/me');
    await afterLogin();
  } catch (e) {
    if (sentAway(e)) return;
    clear(app).append(
      h('p', { class: 'notice', role: 'alert' }, e.message || '잠시 후 다시 해 주세요'),
      h('button', { class: 'btn main', type: 'button', onclick: start }, '다시 열기'),
    );
  }
}

start();
