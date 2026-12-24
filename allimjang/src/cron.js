// 매시 정각 실행: 오늘 기록 열기, 미시작 경고, 저녁 요약.
import { getSettings } from './db.js';
import { kstDate, kstHour, koreanDateLabel } from './dates.js';
import { openDay, streakOf } from './days.js';
import { sendOnce, composeEvening, composeNotStarted, parentUrlOf } from './mailer.js';

const FAMILY = 0; // 가족 전체에 한 통 가는 메일의 아이 번호

export async function runHourly(env, now, fetchImpl) {
  const settings = await getSettings(env);
  const date = kstDate(now);
  const hour = kstHour(now);
  const { results: kids } = await env.DB.prepare('SELECT id, name FROM kids ORDER BY id').all();

  // 아이가 앱을 열지 않은 날도 기록에 남도록 오늘을 먼저 연다(방학 밖이거나 쉬는 날이면 과제 0개).
  const days = [];
  for (const kid of kids) days.push({ kid, day: await openDay(env, kid.id, date) });
  const active = days.filter(({ day }) => day.items.length > 0);
  if (active.length === 0) return;

  const label = koreanDateLabel(date);
  const parentUrl = parentUrlOf(settings.app_origin);

  if (hour === Number(settings.notstarted_hour)) {
    const names = active.filter(({ day }) => day.items.every((i) => !i.done_at)).map(({ kid }) => kid.name);
    if (names.length > 0) {
      await sendOnce(env, { date, kind: 'notstarted', kidId: FAMILY }, composeNotStarted({ label, names, parentUrl }), now, fetchImpl);
    }
  }

  if (hour === Number(settings.evening_hour)) {
    const rows = [];
    for (const { kid, day } of active) {
      const { count } = await streakOf(env, kid.id, date);
      rows.push({
        name: kid.name, total: day.items.length, done: day.items.filter((i) => i.done_at).length,
        missing: day.items.filter((i) => !i.done_at).map((i) => i.title), streak: count,
      });
    }
    await sendOnce(env, { date, kind: 'evening', kidId: FAMILY }, composeEvening({ label, kids: rows, parentUrl }), now, fetchImpl);
  }
}
