// 퀴즈에 나오는 그림(도형, 자, 구슬, 각기둥, 직육면체, 그래프)과 분수 표시. 다른 파일을 쓰지 않아 시험에서 바로 부를 수 있다.
// 그림은 [태그, 속성, 글자] 조각의 목록으로 돌려주고, 화면 요소로 바꾸는 일은 faces.js 의 svgNode 가 한다.
const INK = '#1E2A5A';
const FILL = ['#8FC7F0', '#FFB8C0', '#BDE8C4', '#FFE45C'];
const round = (v) => Math.round(v * 10) / 10;
const stroke = (width = 3.5) => ({ stroke: INK, 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
const label = (x, y, text, size = 20) => ['text', { x: round(x), y: round(y), 'text-anchor': 'middle', 'font-size': size, 'font-family': 'Jua, Gaegu, sans-serif', fill: INK }, text];
const art = (w, h, parts) => ({ viewBox: `0 0 ${w} ${h}`, parts });
const seg = ([x1, y1], [x2, y2], hidden = false) => ['line', { x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), ...stroke(hidden ? 2.4 : 3.5), ...(hidden ? { 'stroke-dasharray': '3 7' } : {}) }];

const SHAPES = { 3: [[96, 16], [178, 146], [18, 130]], 4: [[34, 24], [168, 38], [150, 146], [22, 126]], 5: [[98, 12], [180, 72], [150, 150], [46, 150], [18, 68]], 6: [[58, 16], [140, 16], [182, 82], [140, 148], [58, 148], [16, 82]] };
const shape = (n) => {
  if (n === 0) return art(200, 164, [['circle', { cx: 100, cy: 82, r: 68, fill: FILL[0], ...stroke(4) }]]);
  return SHAPES[n] ? art(200, 164, [['polygon', { points: SHAPES[n].map((p) => p.join(',')).join(' '), fill: FILL[0], ...stroke(4) }]]) : null;
};

// 자: 눈금 0~10. 막대는 a에서 b까지 놓인다.
const ruler = (a, b) => {
  if (!(a >= 0 && b > a && b <= 10)) return null;
  const x = (n) => 26 + n * 42;
  const parts = [['rect', { 'data-bar': 1, x: x(a), y: 12, width: x(b) - x(a), height: 26, rx: 5, fill: FILL[1], ...stroke(3) }], ['rect', { x: 6, y: 50, width: 460, height: 64, rx: 8, fill: '#FFF6CF', ...stroke(3) }]];
  for (const n of [a, b]) parts.push(['line', { x1: x(n), y1: 38, x2: x(n), y2: 50, ...stroke(2), 'stroke-dasharray': '2 5' }]);
  for (let n = 0; n <= 10; n += 1) parts.push(['line', { x1: x(n), y1: 52, x2: x(n), y2: 70, ...stroke(2.4) }], label(x(n), 98, String(n), 22));
  return art(472, 122, parts);
};

const dots = (rows, cols) => art(cols * 46 + 14, rows * 42 + 14, Array.from({ length: rows * cols }, (_, i) => ['circle', { cx: 30 + (i % cols) * 46, cy: 28 + Math.floor(i / cols) * 42, r: 15, fill: FILL[1], ...stroke(3) }]));

// 각기둥·각뿔: 밑면의 꼭짓점을 납작한 원 위에 놓는다. 뒤쪽에 가려지는 모서리는 점선으로 그린다.
const solid = (n, pointed) => {
  if (!(n >= 3 && n <= 6)) return null;
  const angle = (i) => (((n === 5 ? 12 : 20) + (i * 360) / n) * Math.PI) / 180;
  const ring = (cy) => Array.from({ length: n }, (_, i) => [100 + 78 * Math.cos(angle(i)), cy + 24 * Math.sin(angle(i))]);
  const bottom = ring(pointed ? 158 : 160); const top = pointed ? [] : ring(36);
  const xs = bottom.map(([x]) => x); const back = (i) => Math.sin(angle(i)) < 0 && xs[i] !== Math.max(...xs) && xs[i] !== Math.min(...xs);
  const lines = bottom.map((p, i) => seg(p, bottom[(i + 1) % n], Math.sin(angle(i + 0.5)) < 0));
  bottom.forEach((p, i) => lines.push(seg(p, pointed ? [100, 14] : top[i], back(i))));
  if (!pointed) top.forEach((p, i) => lines.push(seg(p, top[(i + 1) % n])));
  const face = pointed ? [] : [['polygon', { points: top.map((p) => p.map(round).join(',')).join(' '), fill: FILL[0], stroke: 'none' }]];
  return art(200, 196, [...face, ...lines]);
};

// 직육면체: 가로 a, 세로 b, 높이 c (cm). 길이에 맞추어 크기를 조금씩 달리한다.
const box = (a, b, c) => {
  if (!(a > 0 && b > 0 && c > 0)) return null;
  const k = 22 / Math.max(1, Math.max(a, b, c) / 7);
  const [w, h, d] = [Math.max(56, a * k), Math.max(44, c * k), Math.max(30, b * k * 0.6)];
  const [x, y] = [16, 20 + d]; const p = (px, py) => [px, py];
  const [A, B, C, D] = [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)];
  const move = ([px, py]) => [px + d, py - d]; const [E, F, G, H] = [A, B, C, D].map(move);
  return art(Math.ceil(x + w + d + 70), Math.ceil(y + h + 40), [
    ['polygon', { points: [A, B, C, D].map((q) => q.map(round).join(',')).join(' '), fill: FILL[0], stroke: 'none' }],
    seg(A, B), seg(B, C), seg(C, D), seg(D, A), seg(E, F), seg(F, G), seg(A, E), seg(B, F), seg(C, G), seg(D, H, true), seg(E, H, true), seg(H, G, true),
    label(x + w / 2, y + h + 27, `${a} cm`, 22), label(x + w + d / 2 + 34, y + h - d / 2 + 22, `${b} cm`, 22), label(x + w + d + 34, y - d + h / 2 + 2, `${c} cm`, 22),
  ]);
};

// "이름=수" 넷. "이름=?" 는 화면에 □ 로 가리고, 칸의 너비는 100에서 나머지를 빼서 구한다.
const shares = (text) => {
  const found = text.split(',').map((t) => /^([가-힣]+)=(?:(\?)\d*|(\d+))$/.exec(t));
  if (found.length !== 4 || !found.every(Boolean)) return null;
  const rest = 100 - found.reduce((sum, [, , , v]) => sum + Number(v || 0), 0);
  return found.map(([, name, hide, v]) => ({ name, v: hide ? rest : Number(v), hide: !!hide }));
};
// 좁은 칸의 이름은 칸 밖(위아래로 번갈아)에 적고 줄로 잇는다. 휴대전화에서도 글자가 읽히게 하기 위해서다.
const NARROW = 15;
// 비율을 적는다. 가린 자리에는 빈 네모를 그린다(글꼴의 □ 는 깨진 글자처럼 보인다).
const percent = (x, y, it, size) => (it.hide
  ? [['rect', { 'data-blank': 1, x: round(x - 19), y: round(y - 15), width: 17, height: 17, rx: 3, fill: '#FFFDF2', ...stroke(2.6) }], label(x + 10, y, '%', size)]
  : [label(x, y, `${it.v}%`, size)]);
const band = (text) => {
  const items = shares(text); if (!items) return null;
  let x = 8; let out = 0; const parts = [];
  items.forEach((it, i) => {
    const w = it.v * 4.24; const mid = x + w / 2; const tight = it.v <= NARROW;
    parts.push(['rect', { x: round(x), y: 58, width: round(w), height: 66, fill: FILL[i], ...stroke(3) }]);
    if (tight) {
      const up = out % 2 === 1; out += 1;
      const lx = Math.min(Math.max(mid, 40), 400);
      parts.push(['line', { x1: round(mid), y1: up ? 58 : 124, x2: round(mid), y2: up ? 46 : 136, ...stroke(2) }], label(lx, up ? 20 : 154, it.name, 18), ...percent(lx, up ? 40 : 174, it, 18));
    } else parts.push(label(mid, 87, it.name), ...percent(mid, 111, it));
    x += w;
  });
  const top = out > 1 ? 0 : 50;
  return { viewBox: `0 ${top} 440 ${(out > 0 ? 180 : 130) - top}`, parts };
};
const pie = (text) => {
  const items = shares(text); if (!items) return null;
  let from = 0; const parts = []; const at = (r, t) => [180 + r * Math.sin(t * 2 * Math.PI), 144 - r * Math.cos(t * 2 * Math.PI)];
  items.forEach((it, i) => {
    const to = from + it.v / 100; const [x1, y1] = at(94, from); const [x2, y2] = at(94, to);
    parts.push(['path', { d: `M180 144L${round(x1)} ${round(y1)}A94 94 0 ${it.v > 50 ? 1 : 0} 1 ${round(x2)} ${round(y2)}Z`, fill: FILL[i], ...stroke(3) }]);
    const tight = it.v <= NARROW; const [lx, ly] = at(tight ? 122 : 56, (from + to) / 2);
    const x = tight ? lx + 14 * Math.sin((from + to) * Math.PI) : lx; // 옆으로는 글자 너비만큼 더 띄운다
    parts.push(label(x, ly - 3, it.name, 18), ...percent(x, ly + 17, it, 18));
    from = to;
  });
  return art(360, 288, parts);
};

const DRAW = { shape, ruler, dots, prism: (n) => solid(n, false), pyramid: (n) => solid(n, true), box };
export function figureArt(f) {
  const [kind, ...rest] = String(f || '').split(':');
  if (kind === 'band' || kind === 'pie') return (kind === 'band' ? band : pie)(rest.join(':'));
  const nums = rest.map(Number);
  if (!Object.hasOwn(DRAW, kind) || nums.length !== { shape: 1, prism: 1, pyramid: 1, ruler: 2, dots: 2, box: 3 }[kind] || !nums.every(Number.isInteger)) return null;
  return DRAW[kind](...nums);
}

// 글을 분수({3/4})와 나머지로 나눈다.
export const splitMath = (text) => String(text).split(/(\{\d+\/\d+\})/).filter(Boolean)
  .map((t) => { const m = /^\{(\d+)\/(\d+)\}$/.exec(t); return m ? { n: m[1], d: m[2] } : t; });

// 부모 화면처럼 글만 적는 곳에 쓸 한 줄 표기: {8/3} → 8/3, 1{2/3} → 1과 2/3
export const plainMath = (text) => String(text).replace(/(\d)\{(\d+)\/(\d+)\}/g, '$1과 $2/$3').replace(/\{(\d+)\/(\d+)\}/g, '$1/$2');
