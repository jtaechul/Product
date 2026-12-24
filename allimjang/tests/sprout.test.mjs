import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sproutStage, sproutSvg, sproutMood, sproutDeco } from '../public/sprout.js';

test('싹은 끝낸 비율에 따라 0~5단계로 자란다', () => {
  const cases = [[0, 5, 0], [1, 5, 1], [4, 5, 4], [5, 5, 5], [1, 2, 3], [1, 1, 5], [2, 8, 1], [7, 8, 4], [0, 0, 0], [1, 8, 1], [0, 3, 0]];
  for (const [done, total, want] of cases) assert.equal(sproutStage(done, total), want, `${done}/${total}`);
});

test('하나라도 남았으면 꽃(5단계)은 피지 않는다', () => {
  for (let total = 2; total <= 12; total++) assert.ok(sproutStage(total - 1, total) <= 4, `total ${total}`);
});

test('표정은 시작 전 졸림, 하는 중 또렷, 다 끝내면 활짝이다', () => {
  assert.equal(sproutMood(0, 5), 'sleep');
  assert.equal(sproutMood(2, 5), 'work');
  assert.equal(sproutMood(5, 5), 'happy');
  assert.equal(sproutMood(0, 0), 'sleep');
});

test('연속 도장 3일부터 리본, 7일부터 나비가 붙는다', () => {
  assert.equal(sproutDeco(0), null); assert.equal(sproutDeco(2), null);
  assert.equal(sproutDeco(3), 'ribbon'); assert.equal(sproutDeco(6), 'ribbon');
  assert.equal(sproutDeco(7), 'butterfly'); assert.equal(sproutDeco(30), 'butterfly');
});

test('그림에는 스크립트나 이벤트 속성, style 속성이 없다', () => {
  for (let stage = 0; stage <= 5; stage++) {
    for (const mood of ['sleep', 'work', 'happy']) {
      for (const deco of [null, 'ribbon', 'butterfly']) {
        const svg = sproutSvg({ stage, mood, sent: true, deco });
        assert.match(svg, /^<svg /);
        assert.ok(!/<script/i.test(svg));
        assert.ok(!/\son\w+=/i.test(svg));
        assert.ok(!/\sstyle=/i.test(svg)); // CSP가 막는 인라인 스타일을 쓰지 않는다
        assert.ok(!/NaN|undefined/.test(svg));
      }
    }
  }
});

test('5단계에는 꽃잎 다섯 장, 4단계에는 꽃봉오리, 0단계에는 줄기가 없다', () => {
  const svg = (stage) => sproutSvg({ stage, mood: 'work', sent: false, deco: null });
  assert.equal((svg(5).match(/class="petal"/g) || []).length, 5);
  assert.equal((svg(4).match(/class="petal"/g) || []).length, 0);
  assert.ok(svg(4).includes('class="bud"'));
  assert.ok(!svg(0).includes('class="stem"'));
  assert.ok(svg(1).includes('class="stem"'));
});

test('알린 뒤에만 종이비행기가, 꾸밈을 줄 때만 리본·나비가 그려진다', () => {
  const base = { stage: 5, mood: 'happy' };
  assert.ok(sproutSvg({ ...base, sent: true, deco: null }).includes('class="fly"'));
  assert.ok(!sproutSvg({ ...base, sent: false, deco: null }).includes('class="fly"'));
  assert.ok(sproutSvg({ ...base, sent: false, deco: 'ribbon' }).includes('class="ribbon"'));
  assert.ok(sproutSvg({ ...base, sent: false, deco: 'butterfly' }).includes('class="butterfly"'));
  assert.ok(!sproutSvg({ ...base, sent: false, deco: null }).includes('class="ribbon"'));
});
