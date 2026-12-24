// 새싹이(화분 캐릭터). 도장이 늘수록 싹이 자라고, 다 끝내면 꽃이 핀다.
// 그림은 이 파일이 만든 고정 SVG뿐이며 사용자 입력은 들어가지 않는다. 움직임은 CSS(kid.css)가 맡는다.

const INK = '#1E2A5A';
const S = `stroke="${INK}" stroke-width="3"`;

// 끝낸 비율을 0~5단계로 바꾼다. 하나라도 남았으면 4단계까지만 자란다.
export function sproutStage(done, total) {
  if (!total || total <= 0) return 0;
  if (done >= total) return 5;
  return Math.min(4, Math.max(done > 0 ? 1 : 0, Math.round((done / total) * 5)));
}

export function sproutMood(done, total) {
  if (!total || done <= 0) return 'sleep';
  return done >= total ? 'happy' : 'work';
}

// 연속 도장 3일부터 리본, 7일부터 나비
export function sproutDeco(streak) {
  if (streak >= 7) return 'butterfly';
  if (streak >= 3) return 'ribbon';
  return null;
}

function face(cx, cy, mood, k = 1) {
  const dx = 9 * k;
  const line = `fill="none" stroke="${INK}" stroke-width="2.5"`;
  const cheeks = `<circle cx="${cx - dx - 7}" cy="${cy + 6}" r="4" fill="#FFB3C1" opacity=".8"/><circle cx="${cx + dx + 7}" cy="${cy + 6}" r="4" fill="#FFB3C1" opacity=".8"/>`;
  if (mood === 'sleep') {
    return cheeks + `<path d="M${cx - dx - 4} ${cy} q4 4 8 0" ${line}/><path d="M${cx + dx - 4} ${cy} q4 4 8 0" ${line}/><path d="M${cx - 3} ${cy + 8} h6" ${line}/>`;
  }
  if (mood === 'happy') {
    return cheeks + `<path d="M${cx - dx - 4} ${cy + 1} q4 -6 8 0" ${line}/><path d="M${cx + dx - 4} ${cy + 1} q4 -6 8 0" ${line}/><path d="M${cx - 6} ${cy + 6} q6 9 12 0 z" fill="#D7263D" stroke="${INK}" stroke-width="2"/>`;
  }
  return cheeks + `<g class="blink"><circle cx="${cx - dx}" cy="${cy}" r="3.2" fill="${INK}"/><circle cx="${cx + dx}" cy="${cy}" r="3.2" fill="${INK}"/></g><path d="M${cx - 5} ${cy + 7} q5 5 10 0" ${line}/>`;
}

function sparkle(x, y, s) {
  const a = s * 0.3;
  return `<path class="twinkle" d="M${x} ${y - s} L${x + a} ${y - a} L${x + s} ${y} L${x + a} ${y + a} L${x} ${y + s} L${x - a} ${y + a} L${x - s} ${y} L${x - a} ${y - a} Z" fill="#FFE45C" stroke="${INK}" stroke-width="1.5"/>`;
}

function plane(x, y) {
  return `<g transform="translate(${x} ${y})"><g class="fly"><path d="M0 9 L24 0 L15 21 L11 13 Z" fill="#fff" stroke="${INK}" stroke-width="2"/><path d="M11 13 L24 0" stroke="${INK}" stroke-width="1.5"/></g></g>`;
}

function zz(x, y) {
  return `<text class="zz" x="${x}" y="${y}" font-family="Gaegu, sans-serif" font-weight="700" font-size="15" fill="${INK}">z</text><text class="zz" x="${x + 9}" y="${y - 11}" font-family="Gaegu, sans-serif" font-weight="700" font-size="11" fill="${INK}">z</text>`;
}

// 화분 테두리에 묶는 빨간 리본
function ribbon() {
  return `<g class="ribbon"><path d="M60 69 L47 61 L47 77 Z" fill="#D7263D" stroke="${INK}" stroke-width="2"/><path d="M60 69 L73 61 L73 77 Z" fill="#D7263D" stroke="${INK}" stroke-width="2"/><circle cx="60" cy="69" r="3.6" fill="#FF8FA3" stroke="${INK}" stroke-width="2"/></g>`;
}

// 화분 왼쪽 위를 나는 나비
function butterfly() {
  return `<g transform="translate(14 22)"><g class="butterfly"><path d="M0 0 q-11 -11 -12 1 q0 9 12 3 z" fill="#BFE3FF" stroke="${INK}" stroke-width="2"/><path d="M0 0 q11 -11 12 1 q0 9 -12 3 z" fill="#E3D4FF" stroke="${INK}" stroke-width="2"/><path d="M0 -3 V7" stroke="${INK}" stroke-width="2.5"/></g></g>`;
}

function plant(stage) {
  if (!stage) return '';
  const top = [0, 52, 44, 36, 30, 28][stage];
  const leaves = [[], [[54, 1, 7]], [[50, 1, 9], [56, -1, 8]], [[44, 1, 10], [52, -1, 10]], [[42, 1, 11], [50, -1, 11]], [[42, 1, 11], [50, -1, 11]]][stage];
  let p = `<path class="stem" d="M60 63 V${top}" stroke="#4FA35B" stroke-width="4" fill="none"/>`;
  for (const [y, d, s] of leaves) {
    const n = (v) => Number(v.toFixed(2));
    p += `<path d="M60 ${y} q${n(1.1 * s * d)} ${n(0.1 * s)} ${n(1.4 * s * d)} ${-s} q${n(-1.1 * s * d)} 0 ${n(-1.4 * s * d)} ${s} z" fill="#8FD694" stroke="${INK}" stroke-width="2.5"/>`;
  }
  if (stage === 4) p += `<ellipse class="bud" cx="60" cy="${top - 5}" rx="5.5" ry="7.5" fill="#FF8FA3" stroke="${INK}" stroke-width="2.5"/>`;
  if (stage === 5) {
    for (let i = 0; i < 5; i++) {
      const t = Math.PI * (i * 0.4 - 0.5);
      p += `<circle class="petal" cx="${(60 + 9 * Math.cos(t)).toFixed(1)}" cy="${(18 + 9 * Math.sin(t)).toFixed(1)}" r="6.5" fill="#FF8FA3" stroke="${INK}" stroke-width="2.5"/>`;
    }
    p += `<circle cx="60" cy="18" r="5.5" fill="#FFE45C" stroke="${INK}" stroke-width="2.5"/>`;
  }
  return `<g class="sway">${p}</g>`;
}

const LABELS = ['씨앗이 잠든 화분', '싹이 튼 화분', '잎이 자란 화분', '쑥쑥 자란 화분', '꽃봉오리가 맺힌 화분', '꽃이 핀 화분'];

// stage 0~5, mood 'sleep'|'work'|'happy', sent(알렸는지), deco null|'ribbon'|'butterfly'
export function sproutSvg({ stage = 0, mood = 'sleep', sent = false, deco = null } = {}) {
  const st = Math.min(5, Math.max(0, Math.round(stage)));
  let extras = '';
  if (mood === 'sleep') extras += zz(94, 50);
  if (mood === 'happy') extras += (deco === 'butterfly' ? sparkle(10, 52, 6) : sparkle(14, 34, 7)) + sparkle(108, 54, 5);
  if (sent) extras += plane(92, -4);
  if (deco === 'butterfly') extras += butterfly();
  const bow = deco === 'ribbon' || deco === 'butterfly' ? ribbon() : '';
  return `<svg class="sprout" viewBox="-8 -12 136 140" role="img" aria-label="새싹이: ${LABELS[st]}">`
    + `<ellipse cx="60" cy="64" rx="24" ry="5" fill="#7A5A44"/>${plant(st)}<g class="bob">`
    + `<path d="M34 70 H86 L80 106 Q60 111 40 106 Z" fill="#F2A65A" ${S}/>`
    + `<rect x="29" y="62" width="62" height="13" rx="5" fill="#F7BE84" ${S}/>${bow}`
    + `${face(60, 89, mood, 0.9)}</g>${extras}</svg>`;
}

// 캐릭터를 그 칸에 그린다. hop이 참이면 한 번 폴짝 뛴다.
export function mountSprout(el, options, hop = false) {
  el.innerHTML = sproutSvg(options);
  el.classList.toggle('hop', false);
  if (hop) { void el.offsetWidth; el.classList.add('hop'); }
}
