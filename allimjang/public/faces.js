// 소감 고르기 단추에 넣는 표정 그림(동그란 얼굴 셋). OS 이모지를 쓰지 않고 직접 그린다.
// 그림은 꾸밈이라 화면 읽기 프로그램에는 숨기고, 단추의 글자가 이름이 된다.

export const FACES = ['fun', 'soso', 'hard'];

const NS = 'http://www.w3.org/2000/svg';
const INK = '#1E2A5A';
const pen = { fill: 'none', stroke: INK, 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
const line = (d) => ['path', { d, ...pen }];
const dot = (cx, cy) => ['circle', { cx, cy, r: 2.3, fill: INK }];
const head = (fill) => ['circle', { cx: 24, cy: 25, r: 19, fill, stroke: INK, 'stroke-width': 2.6 }];
const cheeks = (fill) => [['ellipse', { cx: 12.5, cy: 30, rx: 3.6, ry: 2.4, fill }], ['ellipse', { cx: 35.5, cy: 30, rx: 3.6, ry: 2.4, fill }]];
const small = (d, fill) => ['path', { d, fill, stroke: INK, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }];

// 그림 조각: [태그, 속성] 의 목록
const PARTS = {
  // 눈웃음에 활짝 웃는 입, 옆에 반짝이
  fun: [head('#FFE45C'), ...cheeks('#FF9E8A'), line('M13.5 23 q3.5 -5 7 0'), line('M27.5 23 q3.5 -5 7 0'),
    ['path', { d: 'M15.5 29 q8.5 11 17 0 z', fill: '#fff', stroke: INK, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }],
    small('M41 2.5 l1.4 3.6 3.6 1.4 -3.6 1.4 -1.4 3.6 -1.4 -3.6 -3.6 -1.4 3.6 -1.4 z', '#FFE45C')],
  // 동그란 눈에 일자 입
  soso: [head('#CFE8F7'), ...cheeks('#A9D4EE'), dot(17, 22.5), dot(31, 22.5), line('M17.5 32 h13')],
  // 처진 눈썹에 삐뚤빼뚤한 입, 옆에 땀방울
  hard: [head('#FFD3D8'), ...cheeks('#FFAAB4'), line('M12.5 20 l7 -2.8'), line('M35.5 20 l-7 -2.8'), dot(17, 24.5), dot(31, 24.5),
    line('M16 33.5 q2.7 -3.6 5.4 0 t5.3 0 t5.3 0'), small('M41.5 4 q4 6 0 8.4 q-4 -2.4 0 -8.4 z', '#8CCBF0')],
};

const ROOT = { viewBox: '0 0 48 48', 'aria-hidden': 'true', focusable: 'false' };
const attrs = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${v}"`).join('');

// 그림을 글자로(시험과 미리 보기용).
export function faceSvg(kind) {
  if (!Object.hasOwn(PARTS, kind)) return '';
  return `<svg xmlns="${NS}"${attrs(ROOT)}>${PARTS[kind].map(([tag, o]) => `<${tag}${attrs(o)}/>`).join('')}</svg>`;
}

// 그림을 화면 요소로. 고정된 조각([태그, 속성, 글자])만으로 만든다(글자를 HTML로 해석하지 않는다).
export function svgNode(viewBox, parts) {
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ ...ROOT, viewBox })) svg.setAttribute(k, v);
  for (const [tag, o, text] of parts) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(o)) el.setAttribute(k, String(v));
    if (text) el.textContent = text;
    svg.append(el);
  }
  return svg;
}

export function faceNode(kind) {
  return Object.hasOwn(PARTS, kind) ? svgNode(ROOT.viewBox, PARTS[kind]) : null;
}

// 도장 찍는 곳을 알리는 점선 동그라미.
const RING = [
  ['circle', { cx: 60, cy: 60, r: 52, fill: 'none', stroke: '#D7263D', 'stroke-width': 4, 'stroke-dasharray': '3 9', 'stroke-linecap': 'round' }],
  ['circle', { cx: 60, cy: 60, r: 41, fill: 'none', stroke: '#D7263D', 'stroke-width': 2, 'stroke-dasharray': '2 7', 'stroke-linecap': 'round', opacity: 0.7 }],
];
export function ringNode() {
  return svgNode('0 0 120 120', RING);
}
