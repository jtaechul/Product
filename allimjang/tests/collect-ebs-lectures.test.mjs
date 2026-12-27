import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLectures, parseTeacher, courseUrl, proposableCourseIds } from '../tools/collect-ebs-lectures.mjs';
import { lectureParts, lectureTeacher, splitLectureLabel } from '../src/lectures.js';
import catalog from '../src/data/ebs-catalog.js';
import rules from '../src/data/ebs-rules.js';
import lectures from '../src/data/ebs-lectures.js';

const html = readFileSync(new URL('./fixtures/ebs-course-lectures.html', import.meta.url), 'utf8');

test('강좌 화면에서 강의 이름을 EBS가 적은 그대로 차례대로 읽는다', () => {
  assert.deepEqual(parseLectures(html), ['01강 1. 기분을 말해요(1)_Book1', '02강 1. 기분을 말해요(2)_Book1', '03강 1. 기분을 말해요(3)_Book1']);
});

test('강의 목록이 없는 화면이면 빈 목록을 돌려준다', () => {
  assert.deepEqual(parseLectures('<html><body>없음</body></html>'), []);
});

test('강의 이름에 든 꺾쇠와 줄바꿈은 남지 않는다', () => {
  const odd = '<select name="preList" id="preList"><option value="" data-lectId="LS1">01강 가&amp;나 <b>굵게</b>\n  다 &lt;x&gt;</option></select>';
  assert.deepEqual(parseLectures(odd), ['01강 가&나 굵게 다 x']);
});

test('선생님 이름을 읽는다', () => {
  assert.equal(parseTeacher(html), '전해은');
  assert.equal(parseTeacher('<html></html>'), '');
});

test('강좌 주소는 숫자로 된 강좌 번호만 받는다', () => {
  assert.equal(courseUrl('100006226'), 'https://primary.ebs.co.kr/course/view?courseId=100006226');
  assert.throws(() => courseUrl('1 OR 1'));
});

test('제안에 나올 수 있는 강좌를 모두 모은다', () => {
  const ids = proposableCourseIds(catalog, rules);
  assert.ok(ids.includes('100006226'), '만점왕 국어 1-2');
  assert.ok(ids.includes('100007264'), '만점왕 국어 5-2');
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 20 && ids.length <= 200, String(ids.length));
});

test('모아 둔 강의 이름 자료는 제안에 나올 수 있는 강좌를 빠짐없이 담고, 글자만 들어 있다', () => {
  const byId = new Map(catalog.map((c) => [c.courseId, c]));
  for (const id of proposableCourseIds(catalog, rules)) {
    const entry = lectures[id];
    assert.ok(entry, `${byId.get(id).title}(${id}) 없음`);
    assert.ok(Array.isArray(entry.names) && entry.names.length >= 1, id);
    for (const name of entry.names) assert.ok(typeof name === 'string' && name.length <= 80 && !/[<>\r\n\t]/.test(name), `${id}: ${name}`);
    assert.ok(typeof entry.teacher === 'string' && entry.teacher.length <= 20 && !/[<>]/.test(entry.teacher), id);
  }
});

test('EBS가 적은 강의 이름에서 번호와 이름을 가른다', () => {
  assert.deepEqual(splitLectureLabel('07강 2. 낱말을 정확하게 읽어요(1)_Book1'), { no: 7, find: '07강', name: '2. 낱말을 정확하게 읽어요(1)' });
  assert.deepEqual(splitLectureLabel('북1 01강 덧셈과 뺄셈 (1)'), { no: 1, find: '01강', name: '덧셈과 뺄셈 (1)' });
  assert.deepEqual(splitLectureLabel('01강) 1. 세 자리 수(1)_Book1'), { no: 1, find: '01강', name: '1. 세 자리 수(1)' });
  assert.deepEqual(splitLectureLabel('01강. 계절의 변화(1) BOOK1'), { no: 1, find: '01강', name: '계절의 변화(1)' });
  assert.deepEqual(splitLectureLabel('51강6. 덧셈과 뺄셈3(3)_Book2'), { no: 51, find: '51강', name: '6. 덧셈과 뺄셈3(3)' });
  assert.deepEqual(splitLectureLabel('55강 6. 규칙 찾기(10)_ BOOK1,2'), { no: 55, find: '55강', name: '6. 규칙 찾기(10)' });
  assert.deepEqual(splitLectureLabel('3회 부릉부릉 버스 타고 출발'), { no: 3, find: '3회', name: '부릉부릉 버스 타고 출발' });
  assert.deepEqual(splitLectureLabel('Unit 52. Cylinders'), { no: 52, find: 'Unit 52', name: 'Cylinders' });
  assert.equal(splitLectureLabel('오리엔테이션'), null);
});

test('강좌 주소와 강의 번호로 강의 이름을 찾는다', () => {
  const link = 'https://primary.ebs.co.kr/course/view?courseId=100006226';
  assert.deepEqual(lectureParts(link, 7, 7), [{ no: 7, find: '07강', name: '2. 낱말을 정확하게 읽어요(1)' }]);
  assert.deepEqual(lectureParts(link, 1, 2).map((p) => p.find), ['01강', '02강']);
  assert.equal(lectureTeacher(link), '전해은');
});

test('맨 앞에 오리엔테이션이 낀 강좌도 번호로 찾아 어긋나지 않는다', () => {
  const link = 'https://primary.ebs.co.kr/course/view?courseId=100007264'; // 만점왕 국어 5-2
  const [part] = lectureParts(link, 1, 1);
  assert.equal(part.find, '01강');
  assert.match(part.name, /작품에 대한 의견을 나누어요\(1\)/);
});

test('제안에 나올 수 있는 강좌는 1강부터 마지막 강의까지 이름을 모두 찾을 수 있다', () => {
  const byId = new Map(catalog.map((c) => [c.courseId, c]));
  for (const id of proposableCourseIds(catalog, rules)) {
    const course = byId.get(id);
    const link = `https://primary.ebs.co.kr/course/view?courseId=${id}`;
    for (let no = 1; no <= course.lectures; no += 1) {
      const parts = lectureParts(link, no, no);
      assert.equal(parts.length, 1, `${course.title} ${no}강`);
      assert.ok(parts[0].name.length > 0 && !/[<>]/.test(parts[0].name), `${course.title} ${no}강: ${parts[0].name}`);
    }
  }
});

test('모르는 강좌나 범위를 벗어난 번호면 이름 없이 돌려준다', () => {
  assert.deepEqual(lectureParts('https://primary.ebs.co.kr/course/view?courseId=1', 1, 1), []);
  assert.deepEqual(lectureParts('https://primary.ebs.co.kr/course/view?courseId=100006226', 9999, 9999), []);
  assert.deepEqual(lectureParts(null, 1, 1), []);
  assert.deepEqual(lectureParts('https://example.com/course/view?courseId=100006226', 1, 1), []);
  assert.deepEqual(lectureParts('https://primary.ebs.co.kr/course/view?courseId=100006226', 2, 1), []);
  assert.equal(lectureTeacher(null), '');
});
