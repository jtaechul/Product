// 강의 뒤 퀴즈 화면. 수업 입장권이 그대로 퀴즈 표가 되고, 한 문제를 맞힐 때마다 표에 구멍이 뚫린다.
// 여기서는 화면 조각만 만든다. 서버와 주고받는 일과 순서는 kid.js 가 맡는다.
import { h } from '/dom.js';
import { svgNode } from '/faces.js';
import { figureArt, splitMath } from '/quiz-art.js';

// 분수는 위아래로 쌓아 보여 주고, 화면 읽기 프로그램에는 "4분의 3"으로 읽힌다.
// 네모(□)는 글꼴에 따라 깨진 글자처럼 보여 직접 그리고, 괄호 빈칸은 줄어들거나 줄이 갈리지 않게 한다.
const words = (text) => text.replace(/\( +\)/g, '(\u00a0\u00a0\u00a0\u00a0)').split(/(□)/).filter(Boolean)
  .map((t) => (t === '□' ? h('span', { class: 'blank', role: 'img', 'aria-label': '네모' }) : t));
const math = (text) => splitMath(text).flatMap((t) => (typeof t === 'string' ? words(t)
  : h('span', { class: 'frac', role: 'img', 'aria-label': `${t.d}분의 ${t.n}` }, h('span', {}, t.n), h('span', {}, t.d))));

// 글이 길수록 작은 글자를 쓴다(크기는 quiz.css 가 화면 너비에 맞춰 정한다).
const lengthOf = (text) => splitMath(text).reduce((n, t) => n + (typeof t === 'string' ? t.length : 2), 0);
const sizeOf = (length, steps) => String(steps.filter((limit) => length > limit).length);

const right = (q) => q.pick === q.answer;

function holes(data, fresh = null) {
  const solved = data.questions.slice(0, data.solved);
  return h('div', { class: 'q-holes', role: 'img', 'aria-label': `${data.total}문제 중 ${data.solved}문제를 풀었고 ${solved.filter(right).length}문제를 맞혔어요` },
    data.questions.map((q, i) => h('i', { class: i >= data.solved ? '' : `${right(q) ? 'on' : 'no'}${i === fresh ? ' fresh' : ''}` })));
}

function pickButton(q, i, { picked, busy, onPick }) {
  const solved = q.pick !== undefined;
  const mark = !solved ? (i === picked ? 'wait' : '') : i === q.answer ? 'ok' : i === q.pick ? 'no' : 'dim';
  const tag = mark === 'ok' ? '정답' : mark === 'no' ? '내가 고른 답' : null;
  return h('button', { class: `q-pick ${mark}`.trim(), type: 'button', disabled: solved || busy, onclick: () => onPick(i) },
    h('span', {}, math(q.c[i])), tag ? h('small', {}, tag) : null);
}

function whyBox(q, where) {
  return h('div', { class: `q-why ${where}`, id: where === 'below' ? 'q-why' : null }, h('b', {}, right(q) ? '딩동댕, 맞았어요!' : '괜찮아요. 풀이를 볼까요?'), h('p', {}, math(q.why)));
}

// 문제 한 장. picked 는 서버 답을 기다리는 보기, fresh 는 방금 푼 문제(구멍이 뚫리는 움직임)이다.
export function questionTicket({ head, data, at, picked, busy, error, who, fresh, onPick, onNext }) {
  const q = data.questions[at];
  const solved = q.pick !== undefined;
  const cut = q.q.indexOf('|'); // "읽을 글|물음"
  const ask = q.q.slice(cut + 1);
  const art = q.f ? figureArt(q.f) : null;
  const longest = Math.max(...q.c.map(lengthOf));
  return h('div', { class: 'ticket quiz', id: 'quiz' },
    h('div', { class: 't-body q-body' },
      h('p', { class: 'q-head' }, head, h('span', { class: 'sr' }, ` ${data.total}문제 중 ${at + 1}번째`)),
      cut > 0 ? h('p', { class: cut <= 24 ? 'q-read short' : 'q-read', id: 'q-read' }, math(q.q.slice(0, cut))) : null,
      h('h2', { class: 'q-ask', id: 'q-ask', tabindex: '-1', 'aria-describedby': cut > 0 ? 'q-read' : null, dataset: { size: sizeOf(lengthOf(ask) + (cut > 0 || art ? 16 : 0), [20, 34, 52]) } }, math(ask)),
      art ? h('div', { class: 'q-fig', role: 'img', 'aria-label': '문제에 나오는 그림' }, svgNode(art.viewBox, art.parts)) : null,
      solved ? whyBox(q, 'beside') : null,
      h('div', { class: 'q-foot' }, holes(data, fresh), data.solved === 0 ? h('span', {}, '맞히면 구멍이 뚫려요') : null),
      who,
    ),
    h('div', { class: 't-stub q-stub' },
      h('div', { class: 'q-picks', role: 'group', 'aria-labelledby': 'q-ask', dataset: { size: sizeOf(longest, [5, 9, 16]) } },
        q.c.map((_, i) => pickButton(q, i, { picked, busy, onPick }))),
      error ? h('p', { class: 'err', role: 'alert' }, error) : null,
      solved ? whyBox(q, 'below') : null,
      h('div', { class: 'q-next' }, solved
        ? h('button', { class: 't-go', type: 'button', id: 'q-next', 'aria-describedby': 'q-why', onclick: onNext }, at + 1 < data.total ? '다음 문제' : '결과 보기')
        : h('p', {}, '답을 하나 눌러요'))),
  );
}

// 다 푼 뒤의 표. note 는 소감 칸(안 써도 된다).
export function resultTicket({ head, data, busy, error, who, note, onStamp }) {
  const { total, score } = data;
  return h('div', { class: 'ticket quiz end', id: 'quiz' },
    h('div', { class: 't-body q-body' },
      h('p', { class: 'q-head' }, head),
      h('h2', { class: 'q-ask', id: 'q-ask', tabindex: '-1', dataset: { size: '1' } },
        score === 0 ? `${total}문제를 끝까지 풀었어요` : [h('span', { class: 'line' }, `${total}문제 중 `), h('span', { class: 'line' }, `${score}문제를 맞혔어요`)]),
      h('div', { class: 'q-foot' }, holes(data)),
      who,
    ),
    h('div', { class: 't-stub q-stub' },
      h('p', { class: 'q-say' }, score === total ? '모두 맞혔어요. 정말 잘했어요!' : '틀린 문제는 풀이를 봤으니 괜찮아요.'),
      note,
      error ? h('p', { class: 'err', role: 'alert' }, error) : null,
      h('button', { class: 't-go', type: 'button', disabled: busy, onclick: onStamp }, '도장 찍기')),
  );
}
