// EBS 탭: 지금 하는 강의, 주간 계획 제안 받기, 강좌 바꾸기·추가, 요일 옮기기, 적용.
import { h, clear, api, state, run, button, field, flash, dayPicker, kidChips, noKids, loadKids, currentKid, kstToday } from './shared.js';
import { finishLabel } from '../dom.js';
import { hidesAddress } from '/door.js';
import { appleDevice, relayPanel } from '/gate.js';

const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
const SUBJECTS = ['국어', '수학', '영어', '사회', '과학', '방학생활', '기타'];
const EBS_URL = 'https://primary.ebs.co.kr/course/view?courseId=';
const daysLabel = (days) => [...days].sort((a, b) => a - b).map((d) => DAYS[d - 1]).join(' ') || '요일 없음';
const ebsLink = (courseId) => (/^\d{1,12}$/.test(courseId)
  ? h('a', { href: EBS_URL + courseId, target: '_blank', rel: 'noopener noreferrer' }, 'EBS에서 보기') : null);

// 한 주에 몇 번 보는지와, 그 속도면 언제쯤 끝나는지.
const paceLabel = (remaining, perWeek) => (perWeek > 0 ? `주 ${perWeek}번 · ${finishLabel(remaining, perWeek, kstToday())}` : '');
const hoursLabel = (minutes) => (minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}`);

// 이 기기에 비공개 릴레이가 켜져 있을 때의 안내(까닭은 src/door.js).
function relayCard() {
  const device = appleDevice() || '아이폰';
  return h('section', { class: 'card', id: 'relay' },
    h('h2', { class: 'hand' }, `이 ${device}에서는 EBS가 막힐 수 있습니다`),
    h('p', {}, `${device}의 "비공개 릴레이"가 켜져 있습니다. 켜진 채로 EBS를 열면 하얀 화면에 Forbidden만 나올 때가 있으니, 아래 차례대로 한 번만 꺼 주세요. 아이가 쓰는 아이폰도 같은 방법으로 끕니다.`),
    relayPanel(device),
    h('p', { class: 'hint' }, '5번에서 "내일까지 끄기"를 고르면 하루 안에 다시 켜집니다. 비공개 릴레이는 사이트에 인터넷 주소를 숨기는 기능입니다. 꺼도 인터넷은 그대로 쓸 수 있고, 언제든 다시 켤 수 있습니다.'));
}

// 돌려주는 함수는 이 화면을 다시 볼 때 부른다(고치던 주간 계획은 그대로 두고, 비공개 릴레이만 다시 확인한다).
export async function renderEbs(root) {
  await run(loadKids);
  let data = null; // 서버가 준 현재 배정
  let draft = null; // 고치는 중인 주간 계획: [{ courseId, title, subject, lectures, days:Set }]
  let dirty = false;
  let direction = 'preview'; // 방학에는 다음 학기를 미리 하는 것이 기본이다
  const askDays = new Set([1, 2, 3, 4, 5, 6, 7]);
  let askPerDay = ''; // 평일 하루 강의 수. 비워 두면 학년 기본값
  let askWeekend = ''; // 주말 하루 강의 수. 비워 두면 평일의 절반
  let found = null; // 강좌 찾기 결과
  let findGrade = null; let findSubject = '영어';

  const relaySlot = h('div', { hidden: true });
  const lookRelay = async () => {
    const hidden = await hidesAddress();
    if (typeof hidden !== 'boolean') return; // 확인하지 못했으면 그대로 둔다
    clear(relaySlot).append(...(hidden ? [relayCard()] : []));
    relaySlot.hidden = !hidden;
  };

  const toDraft = (list, weekdaysOf) => list.map((c) => ({ courseId: c.courseId, title: c.title, subject: c.subject, lectures: c.lectures, days: new Set(weekdaysOf(c)) }));

  const load = async () => {
    const kid = currentKid();
    if (!kid) { data = null; return paint(); }
    data = await api('GET', `/api/parent/curriculum?kid=${kid.id}`);
    draft = toDraft(data.current, (c) => c.weekdays);
    dirty = false; found = null; findGrade = data.grade || 1; askPerDay = ''; askWeekend = '';
    return paint();
  };

  const propose = () => run(async () => {
    if (askDays.size === 0) throw new Error('요일을 하나 이상 골라 주세요');
    const r = await api('GET', `/api/parent/curriculum?kid=${state.kidId}&direction=${direction}&weekdays=${[...askDays].sort().join(',')}${askPerDay ? `&perDay=${askPerDay}` : ''}${askWeekend ? `&weekendPerDay=${askWeekend}` : ''}`);
    draft = toDraft(r.proposal.courses, (c) => r.proposal.slots.filter((s) => s.courseId === c.courseId).map((s) => s.weekday));
    dirty = true;
    paint();
  }, '제안을 불러왔습니다. 아래에서 고친 뒤 "이대로 적용"을 눌러 주세요');

  const apply = () => run(async () => {
    const slots = draft.flatMap((d) => [...d.days].map((weekday) => ({ weekday, courseId: d.courseId })));
    const dropped = draft.filter((d) => d.days.size === 0).map((d) => d.title);
    if (dropped.length && !window.confirm(`요일을 고르지 않은 강좌는 빠집니다: ${dropped.join(', ')}. 계속할까요?`)) return false;
    await api('POST', '/api/parent/curriculum/apply', { kid: state.kidId, slots });
    await load();
    return true;
  }, '주간 계획을 적용했습니다');

  const search = () => run(async () => {
    found = (await api('GET', `/api/parent/catalog?grade=${findGrade}&subject=${encodeURIComponent(findSubject)}`)).courses;
    paint();
  });

  function currentCard(kid) {
    const rows = data.current.map((c) => h('div', { class: 'task' },
      h('div', { class: 'rowline' },
        c.subject ? h('span', { class: 'tag hand', dataset: { s: c.subject } }, c.subject) : null,
        h('span', { class: 'task-title hand' }, c.title),
        c.finished ? h('span', { class: 'badge ok' }, '완강') : null),
      h('span', { class: 'task-meta' }, `${daysLabel(c.weekdays)} · ${c.done}/${c.lectures}강 `, ebsLink(c.courseId)),
      c.finished ? null : h('span', { class: 'hint' }, paceLabel(c.lectures - c.done, c.weekdays.length))));
    return h('section', { class: 'card' },
      h('h2', { class: 'hand' }, `${kid.name}의 EBS 강의`),
      data.grade ? null : h('p', { class: 'flash' }, '아직 학년이 없습니다. 아이가 아이 화면에서 학년을 고르거나, 설정 탭에서 학년을 넣으면 강의가 자동으로 배정됩니다.'),
      data.current.length === 0 ? h('p', { class: 'empty' }, '배정된 EBS 강의가 없습니다.') : rows,
      h('p', { class: 'hint' }, 'EBS 강의는 한 번에 한 강씩 나오고, 아이가 한 줄 소감을 적으면 다음 강으로 넘어갑니다. 강의를 보려면 아이 기기에서 EBS 초등에 로그인해 두어야 합니다(휴대전화·태블릿은 EBS가 안내하는 재생 앱도 필요할 수 있습니다).'));
  }

  function draftRow(item) {
    const pace = h('span', { class: 'hint' }, paceLabel(item.lectures, item.days.size));
    return h('div', { class: 'task' },
      h('div', { class: 'rowline' },
        item.subject ? h('span', { class: 'tag hand', dataset: { s: item.subject } }, item.subject) : null,
        h('span', { class: 'task-title hand' }, item.title),
        h('span', { class: 'hint' }, `${item.lectures}강`)),
      dayPicker(item.days, { label: item.title, onChange: () => { dirty = true; applyBar.hidden = false; pace.textContent = paceLabel(item.lectures, item.days.size); } }),
      pace,
      h('div', { class: 'rowline end' }, button('빼기', () => { draft = draft.filter((d) => d !== item); dirty = true; paint(); }, 'small warn')));
  }

  let applyBar = null;
  function planCard() {
    // 고를 과정을 실제 학년과 학기로 보여 준다. 6학년의 겨울처럼 예습할 다음 과정이 없으면 하나만 나온다.
    const { preview, review } = data.terms || {};
    const termLabel = (t) => `${t.grade}학년 ${t.semester}학기`;
    const only = !preview || termLabel(preview) === termLabel(review);
    const dir = h('select', { value: only ? 'review' : direction, onchange: (e) => { direction = e.target.value; } },
      only ? null : h('option', { value: 'preview' }, `${termLabel(preview)} 예습`),
      review ? h('option', { value: 'review' }, `${termLabel(review)} 복습`) : null);
    const max = (data.proposal && data.proposal.maxPerDay) || 5;
    const base = (data.proposal && data.proposal.perDay) || 1;
    const amounts = () => Array.from({ length: max }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1}개 (약 ${hoursLabel((i + 1) * 30)})`));
    const halfLabel = () => `평일 절반(${Math.ceil(Number(askPerDay || base) / 2)}개)`;
    const half = h('option', { value: '' }, halfLabel());
    const weekend = h('select', { value: askWeekend, onchange: (e) => { askWeekend = e.target.value; } }, half, amounts());
    const count = h('select', { value: askPerDay, onchange: (e) => { askPerDay = e.target.value; half.textContent = halfLabel(); } },
      h('option', { value: '' }, `학년 기본(${base}개)`), amounts());
    applyBar = h('div', { class: 'rowline end', hidden: !dirty },
      button('되돌리기', () => run(load)), button('이대로 적용', apply, 'main'));
    return h('section', { class: 'card' },
      h('h2', { class: 'hand' }, '주간 계획 바꾸기'),
      h('div', { class: 'form' },
        h('h3', {}, '학년에 맞춰 새로 제안 받기'),
        ...(data.grade ? [
          field('과정', dir),
          h('div', { class: 'rowline' }, field('평일 강의 수', count, '만점왕 강의 한 편은 약 30분입니다'), field('주말 강의 수', weekend, '토요일과 일요일에 하루에 볼 강의입니다')),
          h('div', {}, h('span', { class: 'hint' }, 'EBS를 할 요일'), dayPicker(askDays, { label: 'EBS' })),
          h('div', { class: 'rowline end' }, button('제안 받기', propose)),
        ] : [h('p', { class: 'hint' }, '학년이 정해져야 제안을 받을 수 있습니다. 설정 탭에서 학년을 먼저 넣어 주세요.')])),
      draft.length === 0 ? h('p', { class: 'empty' }, '계획에 강좌가 없습니다. 제안을 받거나 아래에서 강좌를 넣어 주세요.') : draft.map(draftRow),
      applyBar,
      h('p', { class: 'hint' }, '이어서 하는 강좌는 적용해도 진도가 그대로 남습니다. 뺀 강좌는 멈춥니다.'));
  }

  function findCard() {
    const grade = h('select', { value: findGrade, onchange: (e) => { findGrade = Number(e.target.value); found = null; } },
      [1, 2, 3, 4, 5, 6].map((g) => h('option', { value: g }, `${g}학년`)));
    const subject = h('select', { value: findSubject, onchange: (e) => { findSubject = e.target.value; found = null; } },
      SUBJECTS.map((s) => h('option', { value: s }, s)));
    let picker = null;
    if (found) {
      const pick = h('select', { 'aria-label': '강좌 고르기' }, found.map((c) => h('option', { value: c.courseId }, `${c.title} (${c.lectures}강)`)));
      const add = () => {
        const course = found.find((c) => c.courseId === pick.value);
        if (!course) return;
        if (draft.some((d) => d.courseId === course.courseId)) { flash('이미 계획에 있는 강좌입니다', true); return; }
        // 평일 가운데 수업이 가장 적은 날에 먼저 넣어 둔다. 요일은 위에서 바꿀 수 있다.
        const load = (d) => draft.filter((x) => x.days.has(d)).length;
        const day = [1, 2, 3, 4, 5].sort((a, b) => load(a) - load(b) || a - b)[0];
        draft = [...draft, { courseId: course.courseId, title: course.title, subject: course.subject, lectures: course.lectures, days: new Set([day]) }];
        dirty = true;
        paint();
        flash(`"${course.title}"을 ${DAYS[day - 1]}요일에 넣었습니다. 요일을 확인하고 "이대로 적용"을 눌러 주세요`);
      };
      picker = found.length === 0
        ? h('p', { class: 'empty' }, '이 학년·과목에는 강좌가 없습니다.')
        : h('div', {}, field(`찾은 강좌 ${found.length}개`, pick), h('div', { class: 'rowline end' }, button('계획에 넣기', add)));
    }
    return h('section', { class: 'card' },
      h('h2', { class: 'hand' }, '강좌 찾아서 넣기'),
      h('p', { class: 'hint' }, '제안에 없는 과목(예: 1~2학년 영어)이나 다른 강좌로 바꾸고 싶을 때 씁니다.'),
      h('div', { class: 'rowline' }, field('학년', grade), field('과목', subject)),
      h('div', { class: 'rowline end' }, button('강좌 찾기', search)),
      picker);
  }

  function paint() {
    clear(root);
    const kid = currentKid();
    if (!kid || !data) { root.append(noKids()); return; }
    root.append(relaySlot, kidChips(() => run(load)), currentCard(kid), planCard(), findCard());
  }

  lookRelay();
  await run(load);
  return lookRelay;
}
