// 소감 고르기 단추에 넣는 표정 그림.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faceSvg, FACES } from '../public/faces.js';

test('표정은 세 가지이고 서로 다른 그림이다', () => {
  assert.deepEqual(FACES, ['fun', 'soso', 'hard']);
  const drawn = FACES.map((kind) => faceSvg(kind));
  assert.equal(new Set(drawn).size, 3);
  for (const svg of drawn) {
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
    assert.ok(svg.includes('viewBox="0 0 48 48"'));
    assert.ok(svg.includes('aria-hidden="true"'), '화면 읽기 프로그램은 단추의 글자만 읽는다');
    assert.ok(svg.includes('<circle'), '동그란 얼굴');
  }
});

test('모르는 표정은 그리지 않는다', () => {
  assert.equal(faceSvg('angry'), '');
  assert.equal(faceSvg(undefined), '');
});

test('표정 그림에 OS 이모지나 실행되는 코드가 없다', () => {
  for (const kind of FACES) {
    const svg = faceSvg(kind);
    assert.ok(!/\p{Extended_Pictographic}/u.test(svg));
    assert.ok(!/<script|on[a-z]+=|href/i.test(svg));
  }
});
