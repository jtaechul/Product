// 퀴즈 그림과 분수 표시: 문제은행이 만드는 모든 그림을 실제로 그려 보고, 정답이 새지 않는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figureArt, plainMath, splitMath } from '../public/quiz-art.js';
import { COURSES } from '../src/quiz/bank.js';
import { rngOf } from '../src/quiz/rng.js';

const figures = new Set();
for (const list of Object.values(COURSES)) for (const u of list) (u.make || []).forEach((make, i) => {
  for (let n = 0; n < 120; n += 1) { const { f } = make(rngOf(`${u.name}${i}${n}`)); if (f) figures.add(f); }
});
const texts = (art) => art.parts.filter(([tag]) => tag === 'text').map(([, , t]) => t);

test('문제은행의 모든 그림이 그려지고, 그림 조각이 그림판 밖으로 나가지 않는다', () => {
  const kinds = new Set([...figures].map((f) => f.split(':')[0]));
  assert.deepEqual([...kinds].sort(), ['band', 'box', 'dots', 'pie', 'prism', 'pyramid', 'ruler', 'shape']);
  for (const f of figures) {
    const art = figureArt(f);
    assert.ok(art && art.parts.length > 0, f);
    const [, top, w, tall] = art.viewBox.split(' ').map(Number); const h = top + tall;
    assert.ok(w > 0 && tall > 0, f);
    for (const [tag, o] of art.parts) {
      assert.ok(['path', 'circle', 'rect', 'line', 'text', 'polygon'].includes(tag), `${f} ${tag}`);
      assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(o)), `${f} ${JSON.stringify(o)}`);
      const xs = tag === 'polygon' ? o.points.split(' ').map((p) => Number(p.split(',')[0])) : [o.x, o.cx, o.x1, o.x2].filter((v) => v !== undefined);
      const ys = tag === 'polygon' ? o.points.split(' ').map((p) => Number(p.split(',')[1])) : [o.y, o.cy, o.y1, o.y2].filter((v) => v !== undefined);
      for (const x of xs) assert.ok(x >= 0 && x <= w, `${f} 가로 ${x}/${w}`);
      for (const y of ys) assert.ok(y >= top && y <= h, `${f} 세로 ${y}/${h}`);
    }
  }
});

test('띠그래프의 □ 자리에는 정답인 수를 적지 않는다', () => {
  const art = figureArt('band:축구=45,수영=?25,줄넘기=20,배드민턴=10');
  assert.equal(art.parts.filter(([, o]) => o['data-blank']).length, 1); assert.ok(!texts(art).some((t) => t.includes('25')));
  assert.ok(texts(art).includes('45%'));
  // 서버는 가린 수를 빼고 보낸다. 나머지를 보고 같은 그림을 그린다.
  assert.deepEqual(figureArt('band:축구=45,수영=?,줄넘기=20,배드민턴=10'), art);
  assert.equal(figureArt('band:축구=45,수영=,줄넘기=20,배드민턴=10'), null);
});

test('직육면체에는 가로, 세로, 높이가 적히고, 자의 막대는 눈금에 맞는다', () => {
  assert.deepEqual(texts(figureArt('box:7:3:4')).sort(), ['3 cm', '4 cm', '7 cm']);
  const ruler = figureArt('ruler:2:7');
  const bar = ruler.parts.find(([tag, o]) => tag === 'rect' && o['data-bar']);
  const at = (n) => Number(ruler.parts.find(([tag, , t]) => tag === 'text' && t === String(n))[1].x);
  assert.equal(bar[1].x, at(2)); assert.equal(bar[1].x + bar[1].width, at(7));
});

test('구슬은 줄 수와 칸 수만큼, 도형은 꼭짓점 수만큼 그린다', () => {
  assert.equal(figureArt('dots:4:3').parts.filter(([tag]) => tag === 'circle').length, 12);
  for (const n of [3, 4, 5, 6]) assert.equal(figureArt(`shape:${n}`).parts.find(([tag]) => tag === 'polygon')[1].points.split(' ').length, n);
  assert.equal(figureArt('shape:0').parts[0][0], 'circle');
});

test('각기둥은 모서리가 밑면의 변의 3배, 각뿔은 2배만큼 그려진다', () => {
  const edges = (f) => figureArt(f).parts.filter(([tag]) => tag === 'line').length;
  for (const n of [3, 4, 5, 6]) { assert.equal(edges(`prism:${n}`), 3 * n); assert.equal(edges(`pyramid:${n}`), 2 * n); }
});

test('부모 화면에는 분수를 한 줄 글로 적는다', () => {
  assert.equal(plainMath('{8/3} ÷ 4 = {2/3}'), '8/3 ÷ 4 = 2/3');
  assert.equal(plainMath('1{2/3} L'), '1과 2/3 L');
});

test('모르는 그림은 그리지 않는다', () => {
  for (const f of ['', 'nope:1', 'shape:9', 'box:1:2', 'band:축구=1', undefined]) assert.equal(figureArt(f), null, String(f));
});

test('글에서 분수만 골라 나눈다', () => {
  assert.deepEqual(splitMath('물 1{2/3} L를'), ['물 1', { n: '2', d: '3' }, ' L를']);
  assert.deepEqual(splitMath('분수가 없는 글'), ['분수가 없는 글']);
  assert.deepEqual(splitMath('{1/4}'), [{ n: '1', d: '4' }]);
});
