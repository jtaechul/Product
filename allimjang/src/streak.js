// 연속 도장 계산. 입력과 출력만 있는 순수 함수.
import { addDays } from './dates.js';

// days: [{date, total, done}] (순서 무관). 기록이 없는 날과 과제가 0개인 날은 쉬는 날로 보고 건너뛴다.
// count: 어제부터 거슬러 올라가며 과제를 모두 끝낸 날의 연속 수. 오늘을 다 끝냈으면 1을 더한다.
// recent: 오늘을 포함한 최근 5일의 상태('full' 다 함, 'partial' 일부, 'rest' 쉼, 'today' 오늘 진행 중).
export function computeStreak(days, today) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const stateOf = (date) => {
    const d = byDate.get(date);
    if (!d || d.total === 0) return 'rest';
    if (d.done >= d.total) return 'full';
    return date === today ? 'today' : 'partial';
  };

  let count = stateOf(today) === 'full' ? 1 : 0;
  const earliest = days.reduce((min, d) => (d.date < min ? d.date : min), today);
  for (let date = addDays(today, -1); date >= earliest; date = addDays(date, -1)) {
    const state = stateOf(date);
    if (state === 'full') count += 1;
    else if (state === 'partial') break;
  }

  const recent = [];
  for (let i = 4; i >= 0; i--) {
    const date = addDays(today, -i);
    recent.push({ date, state: stateOf(date) });
  }
  return { count, recent };
}
