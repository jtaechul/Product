// 코드로 그리는 질감: 나무(테이블·주사위 판 테두리), 천(판 바닥), 주사위 면.

function rng(seed) { // 고정 난수 — 새로고침해도 같은 무늬
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** 나뭇결. planks: 세로 널빤지 수(0이면 통판), horizontal: 결 방향을 가로로 */
export function woodCanvas(w, h, { base = '#6B4226', dark = '#3E2413', light = '#9A6A3F', planks = 0, seed = 7, horizontal = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const r = rng(seed);
  const W = horizontal ? h : w, H = horizontal ? w : h;
  if (horizontal) { g.translate(w, 0); g.rotate(Math.PI / 2); }
  g.fillStyle = base; g.fillRect(0, 0, W, H);

  const cols = Math.max(1, planks);
  const pw = W / cols;
  for (let p = 0; p < cols; p++) {
    const x0 = p * pw;
    g.save();
    g.beginPath(); g.rect(x0, 0, pw, H); g.clip();
    // 널빤지마다 살짝 다른 톤
    g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,220,170'},${0.04 + r() * 0.08})`;
    g.fillRect(x0, 0, pw, H);
    // 넓은 결(나이테가 세로로 늘어진 모양)
    const bands = 5 + Math.floor(r() * 4);
    for (let b = 0; b < bands; b++) {
      const bx = x0 + r() * pw, bw = 6 + r() * pw * 0.22;
      const grad = g.createLinearGradient(bx - bw, 0, bx + bw, 0);
      const tint = r() < 0.6 ? dark : light;
      grad.addColorStop(0, 'transparent'); grad.addColorStop(0.5, tint); grad.addColorStop(1, 'transparent');
      g.globalAlpha = 0.10 + r() * 0.14;
      g.fillStyle = grad;
      g.beginPath();
      const ph = r() * 6, amp = 4 + r() * 10, f = 0.002 + r() * 0.004;
      g.moveTo(bx - bw + Math.sin(ph) * amp, 0);
      for (let y = 0; y <= H; y += 16) g.lineTo(bx - bw + Math.sin(ph + y * f) * amp, y);
      for (let y = H; y >= 0; y -= 16) g.lineTo(bx + bw + Math.sin(ph + y * f) * amp, y);
      g.fill();
    }
    // 가는 결 수백 가닥
    const lines = Math.floor(pw * 0.9);
    for (let i = 0; i < lines; i++) {
      const lx = x0 + r() * pw;
      const ph = r() * 6, amp = 1 + r() * 5, f = 0.003 + r() * 0.006;
      g.globalAlpha = 0.04 + r() * 0.13;
      g.strokeStyle = r() < 0.72 ? dark : light;
      g.lineWidth = 0.5 + r() * 1.2;
      g.beginPath();
      const y0 = r() < 0.7 ? 0 : r() * H, y1 = r() < 0.7 ? H : y0 + r() * H * 0.5;
      g.moveTo(lx + Math.sin(ph + y0 * f) * amp, y0);
      for (let y = y0; y <= y1; y += 12) g.lineTo(lx + Math.sin(ph + y * f) * amp + Math.sin(y * 0.05 + ph) * 0.4, y);
      g.stroke();
    }
    // 옹이 하나쯤
    if (r() < 0.45) {
      const kx = x0 + pw * (0.25 + r() * 0.5), ky = H * (0.15 + r() * 0.7), kr = 5 + r() * 9;
      for (let k = 5; k >= 1; k--) {
        g.globalAlpha = 0.10;
        g.strokeStyle = dark; g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(kx, ky, kr * k * 0.55, kr * k * 1.5, 0, 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 0.5; g.fillStyle = dark;
      g.beginPath(); g.ellipse(kx, ky, kr * 0.4, kr * 0.9, 0, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    // 널빤지 이음매
    if (p > 0) {
      g.globalAlpha = 0.55; g.fillStyle = '#1c0f07'; g.fillRect(x0 - 1, 0, 2, H);
      g.globalAlpha = 0.14; g.fillStyle = '#ffe2b8'; g.fillRect(x0 + 1, 0, 1, H);
    }
  }
  g.globalAlpha = 1;
  return c;
}

/** 주사위 판 바닥(남색 천). slots: 남기는 자리 5칸의 [중심x, 중심y, 한 변] (픽셀) */
export function feltCanvas(w, h, { color = '#27375F', slots = [], dividerY = 0, glow = null, unit = 155 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, w, h);
  // 굴리는 자리 가운데가 살짝 밝은 조명. glow = [가운데 x, 가운데 y, 반지름](px)
  const [gx, gy, gr] = glow || [w / 2, h * 0.62, w * 0.62];
  const rad = g.createRadialGradient(gx, gy, 20, gx, gy, gr);
  rad.addColorStop(0, 'rgba(120,150,220,.20)'); rad.addColorStop(1, 'rgba(0,0,0,.28)');
  g.fillStyle = rad; g.fillRect(0, 0, w, h);
  // 천의 보풀
  const r = rng(11);
  for (let i = 0; i < w * h / 26; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.08)';
    g.fillRect(r() * w, r() * h, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  // 남기는 자리: 살짝 어두운 띠 + 점선 칸. unit = 판 위 길이 1이 몇 px인지(선 굵기를 맞춘다)
  if (dividerY) { g.fillStyle = 'rgba(0,0,0,.20)'; g.fillRect(0, 0, w, dividerY); }
  const k = unit / 155;
  g.setLineDash([10 * k, 9 * k]); g.lineWidth = Math.max(1.5, 3 * k); g.strokeStyle = 'rgba(255,255,255,.28)';
  for (const [x, y, s] of slots) {
    const rr = s * 0.16;
    g.beginPath();
    g.roundRect(x - s / 2, y - s / 2, s, s, rr);
    g.stroke();
  }
  g.setLineDash([]);
  return c;
}

/** 주사위 한 면. 상아색 바탕에 눈을 파낸 느낌으로. 1은 큰 빨간 눈 */
export function dieFaceCanvas(value, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const bg = g.createRadialGradient(size * 0.42, size * 0.38, size * 0.1, size / 2, size / 2, size * 0.78);
  bg.addColorStop(0, '#FFFDF7'); bg.addColorStop(0.7, '#F6EFDF'); bg.addColorStop(1, '#E9DFC9');
  g.fillStyle = bg; g.fillRect(0, 0, size, size);
  const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[value];
  const step = size * 0.25, pr = value === 1 ? size * 0.155 : size * 0.092;
  for (const [px, py] of P) {
    const x = size / 2 + px * step, y = size / 2 + py * step;
    // 파인 홈의 밝은 아래 테두리
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.beginPath(); g.arc(x + pr * 0.08, y + pr * 0.1, pr * 1.06, 0, Math.PI * 2); g.fill();
    const grad = g.createRadialGradient(x + pr * 0.25, y + pr * 0.3, pr * 0.1, x, y, pr);
    if (value === 1) { grad.addColorStop(0, '#E8483B'); grad.addColorStop(1, '#A81C16'); }
    else { grad.addColorStop(0, '#3A342E'); grad.addColorStop(1, '#14110E'); }
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, pr, 0, Math.PI * 2); g.fill();
  }
  return c;
}
