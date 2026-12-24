// 부모 화면의 탭들이 함께 쓰는 상태와 도우미.
import { h, clear } from '/dom.js';
import { api } from '/api.js';

export const state = { kids: [], kidId: null, onLoggedOut: null };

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
    if (err && err.status === 401 && err.code === 'LOGIN_REQUIRED') { if (state.onLoggedOut) state.onLoggedOut(); return false; }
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

// 이름표가 붙은 입력 칸. 도움말은 이름표 밖에 두고 입력 칸의 설명으로 잇는다.
let fieldCount = 0;
export function field(label, input, hint) {
  const wrap = h('div', { class: 'field' }, h('label', {}, h('span', {}, label), input));
  if (hint) {
    fieldCount += 1;
    input.setAttribute('aria-describedby', `hint-${fieldCount}`);
    wrap.append(h('span', { class: 'hint', id: `hint-${fieldCount}` }, hint));
  }
  return wrap;
}

export function button(label, onclick, kind = '') {
  return h('button', { class: `btn ${kind}`.trim(), type: 'button', onclick }, label);
}

export { h, clear, api };
