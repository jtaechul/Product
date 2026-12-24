import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCourseList, parseTotal, classifySubject, listUrl } from '../tools/collect-ebs.mjs';
import rules from '../src/data/ebs-rules.js';
import catalog from '../src/data/ebs-catalog.js';

const html = readFileSync(new URL('./fixtures/ebs-list-g5.html', import.meta.url), 'utf8');

test('5학년 목록에서 만점왕 국어 5-2 강좌를 찾는다', () => {
  const list = parseCourseList(html, 5);
  const course = list.find((c) => c.courseId === '100007264');
  assert.deepEqual(course, {
    courseId: '100007264', title: '만점왕 국어 5-2', subject: '국어', grade: 5, semester: 2, lectures: 50, series: '만점왕', complete: true,
  });
});

test('모든 강좌에 숫자로 된 강좌 번호와 1개 이상의 강의가 있다', () => {
  const list = parseCourseList(html, 5);
  assert.equal(list.length, 6);
  for (const c of list) {
    assert.match(c.courseId, /^\d+$/);
    assert.ok(Number.isInteger(c.lectures) && c.lectures >= 1, c.title);
    assert.ok(c.title.length > 0 && !/[<>&]/.test(c.title), c.title);
    assert.equal(c.grade, 5);
    assert.ok(['국어', '수학', '사회', '과학', '영어', '방학생활', '기타'].includes(c.subject), `${c.title}: ${c.subject}`);
  }
  assert.equal(new Set(list.map((c) => c.courseId)).size, list.length);
});

test('전체 강좌 수를 읽는다', () => {
  assert.equal(parseTotal(html), 225);
  assert.equal(parseTotal('<p>없음</p>'), null);
});

test('강좌가 없는 화면에서는 빈 목록을 돌려준다', () => {
  assert.deepEqual(parseCourseList('<html><body>점검 중</body></html>', 5), []);
});

test('강좌 이름으로 과목을 가른다', () => {
  assert.equal(classifySubject('만점왕 수학 5-2', rules), '수학');
  assert.equal(classifySubject('만점왕 국어 5-2', rules), '국어');
  assert.equal(classifySubject('겨울방학생활 5학년', rules), '방학생활');
  assert.equal(classifySubject('니콜쌤의 기적의 초등 필수 영단어1', rules), '영어');
  assert.equal(classifySubject('김주원의 발레교실', rules), '기타');
  assert.equal(classifySubject('역사 이야기', rules, '역사'), '사회'); // 목록에 적힌 과목 이름도 참고한다
  assert.equal(classifySubject('이름만으로는 모르는 강좌', rules, '과학'), '과학');
});

test('학년별 목록 주소를 만든다', () => {
  assert.equal(listUrl(5, 2), 'https://primary.ebs.co.kr/course/grade/list?tab=5s&clsfsSysId=21000013&page=2&sortSequence=5');
  assert.equal(listUrl(1, 1), 'https://primary.ebs.co.kr/course/grade/list?tab=1s&clsfsSysId=21000009&page=1&sortSequence=5');
  assert.throws(() => listUrl(7, 1));
});

test('수집한 목록: 학년마다 국어·수학·영어 강좌가 있고 강좌 번호가 겹치지 않는다', () => {
  assert.ok(catalog.length > 900, `강좌 ${catalog.length}개`);
  for (const grade of [1, 2, 3, 4, 5, 6]) {
    const list = catalog.filter((c) => c.grade === grade);
    assert.equal(new Set(list.map((c) => c.courseId)).size, list.length, `${grade}학년 중복`);
    for (const subject of ['국어', '수학', '영어']) assert.ok(list.some((c) => c.subject === subject), `${grade}학년 ${subject}`);
    for (const c of list) { assert.match(c.courseId, /^\d+$/); assert.ok(c.lectures >= 1); assert.ok(c.title.length > 0 && c.title.length <= 80, c.title); }
  }
  for (const grade of [3, 4, 5, 6]) for (const subject of ['사회', '과학']) assert.ok(catalog.some((c) => c.grade === grade && c.subject === subject), `${grade}학년 ${subject}`);
  for (const grade of [1, 2, 3, 4]) assert.ok(catalog.some((c) => c.grade === grade && c.subject === '방학생활'), `${grade}학년 방학생활`);
  const kor = catalog.find((c) => c.grade === 5 && c.courseId === '100007264');
  assert.equal(kor.title, '만점왕 국어 5-2');
});

test('규칙: 예전 강좌와 평가·특강은 제안에서 빠진다', () => {
  const excluded = (title) => rules.exclude.some((word) => title.includes(word));
  assert.ok(excluded('만점왕 국어 5-2 (구강좌)'));
  assert.ok(excluded('만점왕 단원평가 5-2'));
  assert.ok(excluded('[2주 라이브 특강] 초5- 국어'));
  assert.ok(!excluded('만점왕 국어 5-2'));
  assert.ok(!excluded('겨울방학생활 1학년'));
});
