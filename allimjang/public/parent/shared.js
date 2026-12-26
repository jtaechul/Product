// 부모 화면의 탭들이 함께 쓰는 상태와 도우미.
import { h, clear, clockLabel, dayLabel } from '/dom.js';
import { api } from '/api.js';

// onGate: 로그인이 풀렸거나 가정이 멈췄을 때 부르는 함수. 들어오기 전의 화면에서는 null 로 두고 안내만 보여 준다.
export const state = { kids: [], kidId: null, onGate: null };
const GATE = ['LOGIN_REQUIRED', 'FAMILY_CLOSED', 'PASSWORD_CHANGE'];

export function kstToday() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

// 화면 위쪽에 잠깐 보이는 안내 한 줄
let flashTimer = null;
export function flash(message, bad = false) {
  const box = document.getElementById('flash');
  if (!box) return;
  box.textContent = message;
  box.className = bad ? 'flash bad' : 'flash';
  box.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { box.hidden = true; }, bad ? 6000 : 3000);
}

// 서버에 보내는 일을 감싼다. 실패하면 안내를 보여 주고 false를 돌려준다.
export async function run(work, okMessage) {
  try {
    const result = await work(); // 일을 하지 않고 그만둔 경우 false를 돌려준다
    if (okMessage && result !== false) flash(okMessage);
    return true;
  } catch (err) {
    if (err && GATE.includes(err.code) && state.onGate) { state.onGate(); return false; }
    flash(err && err.message ? err.message : '잠시 후 다시 해 주세요', true);
    return false;
  }
}

export async function loadKids() {
  const settings = await api('GET', '/api/parent/settings');
  state.kids = settings.kids;
  if (!state.kids.some((k) => k.id === state.kidId)) state.kidId = state.kids.length ? state.kids[0].id : null;
  return settings;
}

export const currentKid = () => state.kids.find((k) => k.id === state.kidId) || null;

// 아이 고르기 단추 줄. 고르면 onPick을 부른다.
export function kidChips(onPick) {
  return h('div', { class: 'chips', role: 'group', 'aria-label': '아이 고르기' }, state.kids.map((kid) => h('button', {
    class: 'chip hand', type: 'button', 'aria-pressed': kid.id === state.kidId ? 'true' : 'false',
    onclick: () => { state.kidId = kid.id; onPick(); },
  }, kid.name)));
}

export function noKids() {
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '아직 가입한 아이가 없습니다'),
    h('p', {}, '설정 탭의 가족 코드를 아이 화면의 "처음 만들기"에 넣으면 가입됩니다.'));
}

// 이름표가 붙은 입력 칸. 이름표는 입력 칸 밖에 두고 id로 잇는다(선택 상자의 항목 글자가 이름에 섞이지 않게).
let fieldCount = 0;
export function field(label, input, hint) {
  fieldCount += 1;
  if (!input.id) input.id = `f${fieldCount}`;
  const wrap = h('div', { class: 'field' }, h('label', { for: input.id }, label), input);
  if (hint) {
    input.setAttribute('aria-describedby', `${input.id}-hint`);
    wrap.append(h('span', { class: 'hint', id: `${input.id}-hint` }, hint));
  }
  return wrap;
}

// 요일 고르기: 월~일 단추 일곱 개를 한 줄에. days(Set)를 바로 고치고, 바뀌면 onChange를 부른다.
const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'];
export function dayPicker(days, { label = '', onChange = null, disabled = false } = {}) {
  return h('div', { class: 'daypick', role: 'group', 'aria-label': `${label} 요일 고르기`.trim() }, DAY_NAMES.map((name, i) => {
    const day = i + 1;
    const b = h('button', {
      type: 'button', class: 'day', disabled, 'aria-pressed': days.has(day) ? 'true' : 'false', 'aria-label': `${label} ${name}요일`.trim(),
      onclick: () => {
        if (days.has(day)) days.delete(day); else days.add(day);
        b.setAttribute('aria-pressed', days.has(day) ? 'true' : 'false');
        if (onChange) onChange();
      },
    }, name);
    return b;
  }));
}

// 켜고 끄는 칸. 화면에는 row를 붙이고 값은 input.checked로 읽는다.
export function toggle(label, checked) {
  const input = h('input', { type: 'checkbox', checked });
  return { input, row: h('label', { class: 'switch' }, input, h('span', {}, label)) };
}

// 최근 접속 기록. names는 기록의 종류를 쉬운 말로 바꾸는 표, plain은 굳이 보여 주지 않을 대상 이름.
export function eventsCard(events, names, hint, plain = []) {
  const line = (e) => {
    const who = e.subject && !plain.includes(e.subject) ? `(${e.subject})` : '';
    return `${dayLabel(e.at)} ${clockLabel(e.at)} · ${names[e.kind] || e.kind}${who} · ${e.ok ? '성공' : '실패'} · ${e.device || '기기 모름'} · ${e.ipPrefix || ''}`;
  };
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '최근 접속 기록'),
    h('p', { class: 'hint' }, hint),
    h('div', { class: 'events' }, events.length === 0 ? h('div', {}, '기록이 없습니다.') : events.map((e) => h('div', { class: e.ok ? '' : 'fail' }, line(e)))));
}

export function button(label, onclick, kind = '') {
  return h('button', { class: `btn ${kind}`.trim(), type: 'button', onclick }, label);
}

export { h, clear, api };
