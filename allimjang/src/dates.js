// 한국 시간(Asia/Seoul, UTC+9, 서머타임 없음) 기준 날짜 도우미. 날짜는 'YYYY-MM-DD' 글자로 다룬다.

const KST_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

const shifted = (now) => new Date(now.getTime() + KST_MS);
const utcOf = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

export function kstDate(now) { return shifted(now).toISOString().slice(0, 10); }
export function kstHour(now) { return shifted(now).getUTCHours(); }

// 월=1 … 일=7
export function weekdayOf(date) { const d = utcOf(date).getUTCDay(); return d === 0 ? 7 : d; }

export function addDays(date, n) { return new Date(utcOf(date).getTime() + n * DAY_MS).toISOString().slice(0, 10); }

export function koreanDateLabel(date) {
  const d = utcOf(date);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${WEEKDAY_NAMES[d.getUTCDay()]}요일`;
}

// 'YYYY-MM-DD' 모양이고 실제로 있는 날짜인지
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = utcOf(value);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
