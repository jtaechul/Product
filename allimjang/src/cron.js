// 10분마다 도는 작업: 오늘 기록 열기, 미시작 경고, 저녁 요약, 오래된 것 치우기.
// 한 번에 정해진 수의 가정만 처리하고 나머지는 다음 실행으로 넘긴다(무료 요금제의 한 번 실행 한도 때문).
// 메일은 정한 시각이 된 뒤 가정이 30곳이어도 30분 안에 나간다.
import { getSettings, setSetting } from './db.js';
import { kstDate, kstHour, koreanDateLabel } from './dates.js';
import { openDays, replanOpenItems, streaksOf } from './days.js';
import { sendOnce, composeEvening, composeNotStarted, parentUrlOf, recipientsOf } from './mailer.js';
import { openMailbox } from './mailbox.js';
import { removeUndecided } from './families.js';
import { backupDrops } from './schema.js';
import { oldEvents } from './auth.js';
import { oldDoors } from './door.js';
import { leaveOldDefaults } from './curriculum.js';

export const FAMILIES_PER_RUN = 8;
const MAILS_PER_RUN = 10;
const WHOLE_FAMILY = 0; // 가족 전체에 한 통 가는 메일의 아이 번호
const KEEP_BACKUP_DAYS = 30;

async function cleanUp(env, app, now) {
  await removeUndecided(env, now);
  if (app.backup_since && now.getTime() - new Date(app.backup_since).getTime() > KEEP_BACKUP_DAYS * 86400000) await env.DB.batch(backupDrops(env));
}

// 처음에 "지난 학기 복습"으로 배정된 아이를 "다음 학기 예습"으로 한 번만 바꾼다. 실패해도 알림은 나가야 하므로 여기서 멈추지 않는다.
async function moveToNextTerm(env, app, now) {
  if (app.next_term_default) return;
  try {
    if (await leaveOldDefaults(env, now)) await setSetting(env, 'next_term_default', now.toISOString());
  } catch (e) { console.error('allimjang cron next term', e && e.message); }
}

// 12월 21일로 적어 둔 시작일을 1월 5일로 한 번만 옮긴다(사용자 결정 2026-12-29). 그 전에는 과제가 없으므로 정시 메일도 나가지 않는다.
// 다른 날짜를 넣었거나 비워 둔 가정은 그대로 두고, 옮긴 뒤 부모가 다시 고친 날짜도 건드리지 않는다.
const FIRST_START = '2026-12-21';
const NEW_START = '2027-01-05';
async function moveStart(env, app, date, now) {
  if (app.start_moved) return;
  try {
    await env.DB.prepare('UPDATE families SET vacation_start = ? WHERE vacation_start = ?').bind(NEW_START, FIRST_START).run();
    const { results } = await env.DB.prepare('SELECT id FROM kids WHERE family_id IN (SELECT id FROM families WHERE vacation_start = ?)').bind(NEW_START).all();
    for (const kid of results) await replanOpenItems(env, kid.id, date); // 이미 열어 둔 오늘의 과제도 거둔다
    await setSetting(env, 'start_moved', now.toISOString());
  } catch (e) { console.error('allimjang cron start', e && e.message); }
}

export async function runSchedule(env, now) {
  const app = await getSettings(env);
  await cleanUp(env, app, now);
  await moveToNextTerm(env, app, now);
  const date = kstDate(now);
  await moveStart(env, app, date, now);
  const hour = kstHour(now);
  const { results: due } = await env.DB.prepare(
    `SELECT id, mail_to, mail_done, mail_evening, mail_notstarted, opened_on, notstarted_on, evening_on,
            (mail_notstarted = 1 AND notstarted_hour = ? AND notstarted_on < ?) AS due_notstarted,
            (mail_evening = 1 AND evening_hour = ? AND evening_on < ?) AS due_evening
       FROM families
      WHERE status = 'active' AND (opened_on < ? OR due_notstarted OR due_evening)
      ORDER BY (due_notstarted OR due_evening) DESC, id LIMIT ?`,
  ).bind(hour, date, hour, date, date, FAMILIES_PER_RUN).all();
  if (due.length === 0) return;

  // 아이가 앱을 열지 않은 날도 기록에 남도록 오늘을 먼저 연다(방학 밖이거나 쉬는 날이면 과제 0개).
  const { results: kids } = await env.DB.prepare('SELECT id, family_id, name FROM kids WHERE family_id IN (SELECT value FROM json_each(?)) ORDER BY id')
    .bind(JSON.stringify(due.map((f) => f.id))).all();
  const days = await openDays(env, kids.map((k) => k.id), date);
  const active = kids.filter((kid) => days.get(kid.id).items.length > 0);
  const evening = new Set(due.filter((f) => f.due_evening).map((f) => f.id));
  const streaks = await streaksOf(env, active.filter((kid) => evening.has(kid.family_id)).map((kid) => kid.id), date);

  const label = koreanDateLabel(date);
  const parentUrl = parentUrlOf(app.app_origin);
  const box = await openMailbox(env, app);
  let mails = 0;
  let over = !box || box.broken === date; // 오늘은 더 보낼 수 없다: 연결 안 됨, 구글이 암호를 거절함, 앱 전체의 하루 한도에 닿음
  const marks = [oldEvents(env, now), oldDoors(env, now)];
  for (const family of due) {
    // 이 가정의 아이만 본다. 메일에 다른 가정의 아이가 섞이지 않는다.
    const mine = active.filter((kid) => kid.family_id === family.id).map((kid) => ({ ...kid, items: days.get(kid.id).items }));
    const ready = recipientsOf(family.mail_to).length > 0;
    // 끝난 일이면 참(보냄, 보낼 것 없음, 오늘은 더 보낼 수 없음). 다음 실행이 이어서 보내야 하면 거짓:
    // 이번 실행의 몫이 다 찼거나, 구글이 받지 않아 보내지 않은 것이 분명할 때. 보냈는지 모를 때는 두 번 갈 수 있어 다시 보내지 않는다.
    const send = async (kind, mail) => {
      if (!ready || over) return true;
      if (mails >= MAILS_PER_RUN) return false;
      mails += 1;
      const r = await sendOnce(env, { date, kind, familyId: family.id, kidId: WHOLE_FAMILY, setup: { family, box } }, mail, now);
      if (r.reason === 'LIMIT' || r.reason === 'BAD_LOGIN') over = true;
      return over || !r.notSent;
    };
    const mark = { notstarted: family.notstarted_on, evening: family.evening_on };
    try {
      if (family.due_notstarted) {
        const names = mine.filter((kid) => kid.items.every((i) => !i.done_at)).map((kid) => kid.name);
        if (names.length === 0 || await send('notstarted', composeNotStarted({ label, names, parentUrl }))) mark.notstarted = date;
      }
      if (family.due_evening) {
        const rows = mine.map((kid) => ({
          name: kid.name, total: kid.items.length, done: kid.items.filter((i) => i.done_at).length, streak: streaks.get(kid.id).count,
        }));
        if (rows.length === 0 || await send('evening', composeEvening({ label, kids: rows, parentUrl }))) mark.evening = date;
      }
    } catch (e) { console.error('allimjang cron family', e && e.message); } // 한 가정의 문제가 다른 가정을 막지 않는다
    marks.push(env.DB.prepare('UPDATE families SET opened_on = ?, notstarted_on = ?, evening_on = ? WHERE id = ?').bind(date, mark.notstarted, mark.evening, family.id));
  }
  await env.DB.batch(marks);
}
