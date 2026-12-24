// 기록 탭: 달력에서 날짜를 눌러 그날 내용을 본다.
import { h, clear, api, state, run, button, kidChips, noKids, loadKids, kstToday, currentKid } from './shared.js';
import { kidDayCard } from './today.js';

const DOW = ['월', '화', '수', '목', '금', '토', '일'];
const pad = (n) => String(n).padStart(2, '0');

function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export async function renderHistory(root) {
  await run(loadKids);
  const today = kstToday();
  let month = today.slice(0, 7);
  let picked = null;

  const draw = async () => {
    if (!currentKid()) { clear(root).append(noKids()); return; }
    const { days } = await api('GET', `/api/parent/history?kid=${state.kidId}&month=${month}`);
    const over = picked ? await api('GET', `/api/parent/overview?date=${picked}`) : null;
    clear(root); // 불러온 뒤에 바꿔서 빈 화면이 잠깐 보이지 않게 한다
    const byDate = new Map(days.map((d) => [d.date, d]));
    const [y, m] = month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7; // 월요일부터 시작

    const cells = DOW.map((d) => h('div', { class: 'dow' }, d));
    for (let i = 0; i < lead; i += 1) cells.push(h('div', { class: 'blank' }));
    for (let day = 1; day <= count; day += 1) {
      const date = `${month}-${pad(day)}`;
      const rec = byDate.get(date);
      let kind = ''; let mark = ''; let spoken = '기록 없음';
      if (rec && rec.total > 0 && rec.done === rec.total) { kind = 'full'; mark = '참'; spoken = '다 했음'; }
      else if (rec && rec.total > 0) { kind = 'partial'; mark = `${rec.done}/${rec.total}`; spoken = `${rec.total}개 중 ${rec.done}개`; }
      else if (rec) { kind = 'rest'; mark = '쉼'; spoken = '쉬는 날'; }
      cells.push(h('button', {
        type: 'button', class: kind, disabled: date > today, 'aria-pressed': date === picked ? 'true' : 'false',
        'aria-label': `${m}월 ${day}일 ${spoken}`, onclick: () => { picked = date; run(draw); },
      }, h('span', {}, String(day)), h('span', { class: 'state' }, mark)));
    }

    root.append(
      kidChips(() => { picked = null; run(draw); }),
      h('section', { class: 'card' },
        h('div', { class: 'monthbar' },
          button('이전 달', () => { month = shiftMonth(month, -1); picked = null; run(draw); }, 'small'),
          h('h2', { class: 'hand' }, `${y}년 ${m}월`),
          h('button', { class: 'btn small', type: 'button', disabled: month >= today.slice(0, 7), onclick: () => { month = shiftMonth(month, 1); picked = null; run(draw); } }, '다음 달')),
        h('div', { class: 'cal' }, cells),
        h('p', { class: 'hint' }, '빨간 동그라미는 다 한 날, 숫자는 끝낸 개수, "쉼"은 과제가 없던 날입니다. 날짜를 누르면 그날 내용이 아래에 나옵니다.')));

    if (over) {
      const kid = over.kids.find((k) => k.id === state.kidId);
      const [, pm, pd] = picked.split('-').map(Number);
      root.append(h('h3', { class: 'hand' }, `${pm}월 ${pd}일`));
      if (kid) root.append(kidDayCard(kid, picked, () => run(draw)));
    }
  };
  await run(draw);
  return null;
}
