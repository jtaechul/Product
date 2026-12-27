// EBS 강좌의 강의 이름 찾기. 자료(src/data/ebs-lectures.js)에 없는 강좌나 번호는 이름 없이 돌려준다.
import lectures from './data/ebs-lectures.js';
import { EBS_COURSE_URL } from './planner.js';

// EBS가 적은 강의 이름에서 번호 부분("07강", "7회", "Unit 7")과 나머지 이름을 가른다. 번호가 없으면 null.
export function splitLectureLabel(label) {
  const text = String(label);
  const m = /(?:^|\s)(\d{1,3})\s*(강|회)\.?(?=\s|\d|$|[^\d\s])/.exec(text) || /^(Unit)\s*(\d{1,3})\.?/i.exec(text);
  if (!m) return null;
  const isUnit = /^unit$/i.test(m[1]);
  const no = Number(isUnit ? m[2] : m[1]);
  const find = m[0].trim().replace(/\.$/, '');
  const name = (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length))
    .replace(/^\s*북\s*\d\s*/, '')
    .replace(/^\s*\)/, '') // "01강) 이름"의 괄호
    .replace(/[\s_\-]*\(?\s*BOOK\s*\d(?:\s*,\s*\d)*\s*\)?\s*$/i, '')
    .replace(/\s+/g, ' ').trim();
  return { no, find, name };
}

function entryOf(link) {
  if (typeof link !== 'string' || !link.startsWith(EBS_COURSE_URL)) return null;
  const id = link.slice(EBS_COURSE_URL.length);
  return /^\d{1,12}$/.test(id) && Object.hasOwn(lectures, id) ? lectures[id] : null;
}

// 그 강좌의 from~to 번째 강의. 찾은 것만 돌려준다: [{ no, find, name }]
export function lectureParts(link, from, to) {
  const entry = entryOf(link);
  if (!entry || !Number.isInteger(from) || !Number.isInteger(to) || to < from || to - from > 20) return [];
  const byNo = new Map();
  for (const label of entry.names) {
    const part = splitLectureLabel(label);
    if (part && !byNo.has(part.no)) byNo.set(part.no, part);
  }
  const parts = [];
  for (let no = from; no <= to; no += 1) if (byNo.has(no)) parts.push(byNo.get(no));
  return parts;
}

export function lectureTeacher(link) {
  const entry = entryOf(link);
  return entry ? entry.teacher : '';
}
