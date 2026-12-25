// 화면 조각을 만드는 작은 도우미. 글자는 항상 textContent로 넣는다(HTML로 해석하지 않는다).

// h('button', { class: 'task', onclick: fn, hidden: false }, '글자', 다른요소, …)
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  let late = null; // value·checked는 자식(option 등)을 붙인 뒤에 넣어야 한다
  for (const [key, value] of Object.entries(props || {})) {
    if (key === 'value' || key === 'checked') { (late = late || {})[key] = value; continue; }
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  if (late) {
    if ('value' in late && late.value != null) el.value = String(late.value);
    if ('checked' in late) el.checked = !!late.checked;
  }
  return el;
}

export function clear(el) { el.replaceChildren(); return el; }

// 이름 뒤에 붙는 말: 받침이 있으면 "이의", 없으면 "의" (가람이의 / 나래의)
export function possessive(name) {
  const last = name.charCodeAt(name.length - 1);
  const hangul = last >= 0xac00 && last <= 0xd7a3;
  return name + (hangul && (last - 0xac00) % 28 !== 0 ? '이의' : '의');
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
export function weekdayName(date) {
  const [y, m, d] = date.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

// 'T'가 들어간 시각 글자를 한국 시간 "오후 3:05" 모양으로
export function clockLabel(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  const hh = d.getUTCHours(); const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh < 12 ? '오전' : '오후'} ${hh % 12 === 0 ? 12 : hh % 12}:${mm}`;
}

// 도장이 언제 찍혔는지 한 줄로. 그날이 아닌 다른 날에 찍었으면(부모가 지난 날을 대신 찍은 경우) 날짜도 붙인다.
export function doneLabel(item, date) {
  const stampedOn = new Date(new Date(item.doneAt).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const when = stampedOn === date ? clockLabel(item.doneAt) : `${dayLabel(item.doneAt)} ${clockLabel(item.doneAt)}`;
  return item.doneBy === 'parent' ? `${when}에 부모가 대신 찍었습니다` : `${when}에 끝냈습니다`;
}

// 남은 강의 수와 한 주에 보는 횟수로, 몇 주 뒤 언제쯤 끝나는지 한 줄로. 끝났거나 요일이 없으면 빈 글자.
export function finishLabel(remaining, perWeek, today) {
  if (!(remaining > 0) || !(perWeek > 0)) return '';
  const weeks = Math.ceil(remaining / perWeek);
  const end = new Date(new Date(`${today}T00:00:00Z`).getTime() + weeks * 7 * 86400000);
  return `약 ${weeks}주 뒤(${end.getUTCMonth() + 1}월 ${end.getUTCDate()}일쯤) 끝납니다`;
}

// 시각 글자를 한국 날짜 "12월 28일" 모양으로
export function dayLabel(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

// ───────── EBS 강의를 보러 나갔다 온 시간 ─────────
// 기기 저장소에 넣어 둔 글자(raw)를 읽고, 새로 넣을 글자를 돌려준다. 모양: { date, items: { 항목번호: { sec, leftAt } } }
// sec 는 지금까지 쌓인 초, leftAt 은 나가 있는 중이면 나간 때(밀리초). 날이 다르거나 깨진 값은 버린다.
const AWAY_MAX_SEC = 3 * 3600; // 한 번 나갔다 온 시간으로 셀 수 있는 가장 긴 시간

function readLessons(raw, date) {
  const items = {};
  try {
    const saved = JSON.parse(raw);
    if (!saved || saved.date !== date || !saved.items || typeof saved.items !== 'object' || Array.isArray(saved.items)) return items;
    for (const [key, v] of Object.entries(saved.items)) {
      if (!/^[1-9]\d{0,11}$/.test(key) || !v || !Number.isInteger(v.sec) || v.sec < 0) continue;
      if (v.leftAt !== null && !(typeof v.leftAt === 'number' && Number.isFinite(v.leftAt))) continue;
      items[key] = { sec: v.sec, leftAt: v.leftAt };
    }
  } catch { /* 깨진 글자면 빈 기록으로 본다 */ }
  return items;
}

const awaySec = (leftAt, now) => Math.min(AWAY_MAX_SEC, Math.max(0, Math.floor((now - leftAt) / 1000)));

// 그 강의를 보러 나갔다고 적는다. 이미 나가 있는 중이면 처음 나간 때를 그대로 둔다.
export function lessonLeave(raw, date, id, now) {
  const items = readLessons(raw, date);
  const was = items[id] || { sec: 0, leftAt: null };
  items[id] = { sec: was.sec, leftAt: was.leftAt ?? now };
  return JSON.stringify({ date, items });
}

// 돌아왔다고 적는다. 나가 있던 강의마다 그 사이의 시간을 더한다.
export function lessonReturn(raw, date, now) {
  const items = readLessons(raw, date);
  for (const v of Object.values(items)) {
    if (v.leftAt === null) continue;
    v.sec += awaySec(v.leftAt, now);
    v.leftAt = null;
  }
  return JSON.stringify({ date, items });
}

// 그 강의를 보러 나가 있는 중이면 참.
export function lessonIsAway(raw, date, id) {
  const v = readLessons(raw, date)[id];
  return !!v && v.leftAt !== null;
}

// 그 강의를 보고 온 시간(초). 한 번도 나간 적이 없으면 null. 나가 있는 중이면 지금까지의 시간도 센다.
export function lessonSeconds(raw, date, id, now) {
  const v = readLessons(raw, date)[id];
  if (!v) return null;
  return v.sec + (v.leftAt === null ? 0 : awaySec(v.leftAt, now));
}

export function watchLabel(sec) {
  if (!Number.isInteger(sec) || sec < 0) return '';
  if (sec < 60) return '1분이 안 돼요';
  const min = Math.round(sec / 60);
  if (min < 60) return `약 ${min}분`;
  return min % 60 === 0 ? `약 ${min / 60}시간` : `약 ${Math.floor(min / 60)}시간 ${min % 60}분`;
}
