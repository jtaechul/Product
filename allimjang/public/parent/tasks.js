// 과제 탭: 아이별 과제 목록, 추가·수정, 현재 쪽 고치기, 하루 쉬기.
import { h, clear, api, state, run, button, field, kidChips, noKids, loadKids, kstToday, currentKid } from './shared.js';

const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
const SUBJECTS = ['국어', '수학', '영어', '사회', '과학', '독서', '운동', '방학생활', '기타'];
const PROOFS = [['check', '눌러서 체크'], ['photo', '사진 올리기'], ['note', '한 줄 소감']];
const PROOF_NAME = Object.fromEntries(PROOFS);

function weekdaysLabel(days) {
  if (days.length === 7) return '매일';
  if (days.join('') === '12345') return '평일';
  return days.map((d) => DAYS[d - 1]).join(' ');
}

function taskMeta(task) {
  const parts = [weekdaysLabel(task.weekdays), PROOF_NAME[task.proof] || ''];
  if (task.kind !== 'plain') {
    if (task.finished) parts.push('다 풀었음');
    else {
      parts.push(`지금 ${task.current}${task.unit}`, `하루 ${task.perDay}${task.unit}`);
      if (task.lastNo) parts.push(`마지막 ${task.lastNo}${task.unit}`);
    }
  }
  return parts.filter(Boolean).join(' · ');
}

// 추가·수정 양식. task가 있으면 수정이다.
function taskForm(task, kidId, done) {
  const editing = !!task; const ebs = editing && task.kind === 'ebs';
  let kind = editing ? task.kind : 'plain';
  const title = h('input', { type: 'text', maxlength: 60, value: editing ? task.title : '', placeholder: '예: 수학 문제집', disabled: ebs });
  const subject = h('select', { disabled: ebs, value: editing && task.subject ? task.subject : '국어' },
    [...new Set([...(editing && task.subject ? [task.subject] : []), ...SUBJECTS])].map((s) => h('option', { value: s }, s)));
  const proof = h('select', { disabled: ebs, value: editing ? task.proof : 'check' }, PROOFS.map(([value, label]) => h('option', { value }, label)));
  const picked = new Set(editing ? task.weekdays : [1, 2, 3, 4, 5]);
  const dayBoxes = DAYS.map((name, i) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: picked.has(i + 1), onchange: (e) => (e.target.checked ? picked.add(i + 1) : picked.delete(i + 1)) }), name));
  const unit = h('input', { type: 'text', maxlength: 4, value: editing && task.unit ? task.unit : '쪽' });
  const start = h('input', { type: 'number', min: 1, inputmode: 'numeric', value: 1 });
  const perDay = h('input', { type: 'number', min: 1, inputmode: 'numeric', value: editing && task.perDay ? task.perDay : 2 });
  const lastNo = h('input', { type: 'number', min: 1, inputmode: 'numeric', value: editing && task.lastNo ? task.lastNo : '', placeholder: '모르면 비워 둡니다' });
  const range = h('div', { class: 'rowline', hidden: kind !== 'progress' },
    editing ? null : field('시작 번호', start),
    field('하루 분량', perDay), field('마지막 번호', lastNo), field('단위', unit, '쪽, 장, 회 등'));
  const kindPick = editing ? null : h('div', { class: 'checks', role: 'radiogroup', 'aria-label': '과제 종류' },
    [['plain', '매번 같은 과제'], ['progress', '진도가 나가는 문제집']].map(([value, label]) => h('label', { class: 'check' },
      h('input', { type: 'radio', name: 'kind', checked: value === kind, onchange: () => { kind = value; range.hidden = kind !== 'progress'; } }), label)));

  const num = (input) => (input.value === '' ? null : Number(input.value));
  const save = () => run(async () => {
    const body = { kid: kidId, kind, title: title.value, subject: subject.value, weekdays: [...picked], proof: proof.value };
    if (kind === 'progress') Object.assign(body, { unit: unit.value, perDay: num(perDay), lastNo: num(lastNo), start: num(start) });
    if (editing) await api('PUT', `/api/parent/tasks/${task.id}`, body);
    else await api('POST', '/api/parent/tasks', body);
    await done();
  }, editing ? '과제를 고쳤습니다' : '과제를 추가했습니다');

  return h('div', { class: 'form' },
    h('h3', {}, editing ? '과제 고치기' : '새 과제'),
    ebs ? h('p', { class: 'hint' }, 'EBS 강의 과제는 요일만 바꿀 수 있습니다.') : null,
    kindPick,
    h('div', { class: 'rowline' }, field('과제 이름', title), field('과목', subject)),
    h('div', {}, h('span', { class: 'hint' }, '하는 요일'), h('div', { class: 'checks' }, dayBoxes)),
    h('div', { class: 'rowline' }, field('끝냈다는 표시', proof, '사진은 일주일 뒤 자동으로 지워집니다')),
    ebs ? null : range,
    h('div', { class: 'rowline end' }, button('취소', done), button('저장', save, 'main')));
}

function positionForm(task, done) {
  const input = h('input', { type: 'number', min: 1, inputmode: 'numeric', value: task.finished ? '' : task.current });
  const save = () => run(async () => {
    await api('POST', `/api/parent/tasks/${task.id}/position`, { start: input.value === '' ? null : Number(input.value) });
    await done();
  }, '진도를 고쳤습니다');
  return h('div', { class: 'form' },
    h('h3', {}, `"${task.title}" 지금 진도 고치기`),
    h('div', { class: 'rowline' }, field(`다음에 할 ${task.unit} 번호`, input, '아이가 앞서 풀었거나 건너뛰었을 때 맞춰 줍니다')),
    h('div', { class: 'rowline end' }, button('취소', done), button('저장', save, 'main')));
}

function skipCard(tasks, skips, redraw) {
  const date = h('input', { type: 'date', min: kstToday(), value: kstToday() });
  const which = h('select', {}, h('option', { value: '' }, '모든 과제'), tasks.map((t) => h('option', { value: t.id }, t.title)));
  const add = () => run(async () => {
    await api('POST', '/api/parent/skips', { kid: state.kidId, date: date.value, taskId: which.value === '' ? null : Number(which.value) });
    await redraw();
  }, '쉬는 날을 넣었습니다');
  const label = (s) => {
    const [, m, d] = s.date.split('-').map(Number);
    return `${m}월 ${d}일 · ${s.taskId ? (s.title || '지워진 과제') : '모든 과제'}`;
  };
  return h('section', { class: 'card' },
    h('h2', { class: 'hand' }, '하루 쉬기'),
    h('p', { class: 'hint' }, '여행이나 아픈 날처럼 과제를 빼고 싶은 날을 넣습니다. 쉰 날은 연속 도장이 끊기지 않습니다.'),
    h('div', { class: 'rowline' }, field('날짜', date), field('쉴 과제', which)),
    h('div', { class: 'rowline end' }, button('쉬는 날 넣기', add)),
    skips.map((s) => h('div', { class: 'task' }, h('div', { class: 'rowline' },
      h('span', { class: 'item-words' }, label(s)),
      button('지우기', () => run(async () => { await api('DELETE', `/api/parent/skips/${s.id}`); await redraw(); }, '지웠습니다'), 'small')))));
}

export async function renderTasks(root) {
  await run(loadKids);
  let open = null; // { type: 'new' | 'edit' | 'position', id }

  const draw = async () => {
    const kid = currentKid();
    if (!kid) { clear(root).append(noKids()); return; }
    const [{ tasks }, { skips }] = await Promise.all([
      api('GET', `/api/parent/tasks?kid=${kid.id}`), api('GET', `/api/parent/skips?kid=${kid.id}`)]);
    clear(root); // 불러온 뒤에 바꿔서 빈 화면이 잠깐 보이지 않게 한다
    const close = () => { open = null; return run(draw); };
    const rows = tasks.map((task) => {
      if (open && open.id === task.id) return open.type === 'edit' ? taskForm(task, kid.id, close) : positionForm(task, close);
      const remove = () => run(async () => {
        if (!window.confirm(`"${task.title}" 과제를 지울까요? 지난 기록은 남습니다.`)) return false;
        await api('DELETE', `/api/parent/tasks/${task.id}`);
        await draw();
      });
      return h('div', { class: 'task' },
        h('div', { class: 'rowline' },
          task.subject ? h('span', { class: 'tag hand', dataset: { s: task.subject } }, task.subject) : null,
          h('span', { class: 'task-title hand' }, task.title),
          task.kind === 'ebs' ? h('span', { class: 'badge' }, 'EBS') : null),
        h('span', { class: 'task-meta' }, taskMeta(task)),
        h('div', { class: 'rowline' },
          button('고치기', () => { open = { type: 'edit', id: task.id }; run(draw); }, 'small'),
          task.kind !== 'plain' ? button('진도 고치기', () => { open = { type: 'position', id: task.id }; run(draw); }, 'small') : null,
          button('지우기', remove, 'small warn')));
    });
    root.append(
      kidChips(() => { open = null; run(draw); }),
      h('section', { class: 'card' },
        h('h2', { class: 'hand' }, `${kid.name}의 과제`),
        tasks.length === 0 ? h('p', { class: 'empty' }, '아직 과제가 없습니다. 아래 단추로 추가해 주세요.') : rows,
        open && open.type === 'new'
          ? taskForm(null, kid.id, close)
          : h('div', { class: 'rowline end' }, button('과제 추가', () => { open = { type: 'new' }; run(draw); }, 'main'))),
      skipCard(tasks, skips, draw));
  };
  await run(draw);
  return null;
}
