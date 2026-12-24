import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kstDate, kstHour, weekdayOf, addDays, koreanDateLabel, isDate } from '../src/dates.js';

test('한국 시간으로 날짜가 바뀐다', () => {
  assert.equal(kstDate(new Date('2026-12-27T15:00:00Z')), '2026-12-28'); // 한국 0시
  assert.equal(kstDate(new Date('2026-12-27T14:59:59Z')), '2026-12-27');
  assert.equal(kstHour(new Date('2026-12-28T10:00:00Z')), 19);
  assert.equal(kstHour(new Date('2026-12-27T15:00:00Z')), 0);
});

test('요일은 월=1, 일=7이다', () => {
  assert.equal(weekdayOf('2026-12-28'), 1);
  assert.equal(weekdayOf('2026-12-27'), 7);
  assert.equal(weekdayOf('2027-01-02'), 6);
});

test('날짜 더하기는 달과 해를 넘긴다', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
  assert.equal(addDays('2026-12-28', 0), '2026-12-28');
});

test('날짜 표시는 "12월 28일 월요일" 모양이다', () => {
  assert.equal(koreanDateLabel('2026-12-28'), '12월 28일 월요일');
  assert.equal(koreanDateLabel('2027-01-03'), '1월 3일 일요일');
});

test('날짜 글자 검사는 없는 날짜를 거절한다', () => {
  assert.equal(isDate('2026-12-28'), true);
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(isDate('2026-1-5'), false);
  assert.equal(isDate(null), false);
});
