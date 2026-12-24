// 날짜별 과제 배정과 진도 계산. 입력과 출력만 있는 순수 함수(데이터베이스·시계를 쓰지 않는다).
import { weekdayOf } from './dates.js';

export const EBS_COURSE_URL = 'https://primary.ebs.co.kr/course/view?courseId=';

const isRanged = (task) => task.kind === 'progress' || task.kind === 'ebs';

// 그 과제에서 지금까지 끝낸 마지막 번호. 부모가 현재 위치를 고친 뒤(base_set_at)의 완료 기록만 센다.
export function progressOf(task, doneItems) {
  let last = task.base_start - 1;
  for (const item of doneItems) {
    if (item.task_id !== task.id || item.no_to == null || !item.done_at) continue;
    if (item.done_at >= task.base_set_at && item.no_to > last) last = item.no_to;
  }
  return last;
}

// 마지막 번호가 정해져 있고 거기까지 끝냈으면 참.
export function isFinished(task, doneItems) {
  return isRanged(task) && task.last_no != null && progressOf(task, doneItems) >= task.last_no;
}

export function ebsLink(courseId) {
  return typeof courseId === 'string' && /^\d{1,12}$/.test(courseId) ? EBS_COURSE_URL + courseId : null;
}

function rangeTitle(task, from, to) {
  const unit = task.unit || (task.kind === 'ebs' ? '강' : '쪽');
  return from === to ? `${task.title} ${to}${unit}` : `${task.title} ${from}~${to}${unit}`;
}

// 그 날짜에 아이가 할 과제 목록. vacation이 null이거나 비어 있으면 매일을 방학으로 본다.
export function planDay({ date, tasks, skips, doneItems, vacation }) {
  if (vacation) {
    if (vacation.start && date < vacation.start) return [];
    if (vacation.end && date > vacation.end) return [];
  }
  const todaysSkips = skips.filter((s) => s.date === date);
  if (todaysSkips.some((s) => s.task_id == null)) return [];
  const skipped = new Set(todaysSkips.map((s) => s.task_id));
  const weekday = String(weekdayOf(date));

  const items = [];
  for (const task of tasks) {
    if (!task.active || skipped.has(task.id)) continue;
    if (!String(task.weekdays).split(',').includes(weekday)) continue;
    const base = { task_id: task.id, kind: task.kind, subject: task.subject || '', sort: task.sort };
    if (!isRanged(task)) {
      items.push({ ...base, title: task.title, proof: task.proof, no_from: null, no_to: null, link: null });
      continue;
    }
    const from = progressOf(task, doneItems) + 1;
    if (task.last_no != null && from > task.last_no) continue; // 다 끝낸 과제
    const perDay = Math.max(1, task.per_day || 1);
    const to = task.last_no != null ? Math.min(from + perDay - 1, task.last_no) : from + perDay - 1;
    items.push({
      ...base,
      title: rangeTitle(task, from, to),
      proof: task.kind === 'ebs' ? 'note' : task.proof,
      no_from: from,
      no_to: to,
      link: task.kind === 'ebs' ? ebsLink(task.course_id) : null,
    });
  }
  return items.sort((a, b) => a.sort - b.sort || a.task_id - b.task_id);
}
