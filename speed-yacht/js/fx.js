// 화면 효과 — 색종이, 떠오르는 점수, 숫자 올라가기, 큰 글자 알림. 전부 코드로 그린다(이미지 없음).
const rand = (a, b) => a + Math.random() * (b - a);
const COLORS = ['#E2553D', '#F2B63C', '#3F7FBF', '#5BA86B', '#F6EFDF', '#E58FA8'];
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let cv = null, g = null, parts = [], shapes = [], raf = 0, last = 0;

function ensure() {
  if (cv) return;
  cv = document.createElement('canvas');
  cv.className = 'fx-canvas';
  document.body.appendChild(cv);
  g = cv.getContext('2d');
  const fit = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  addEventListener('resize', fit);
}

function loop(now) {
  const dt = Math.min(0.04, (now - last) / 1000); last = now;
  g.clearRect(0, 0, innerWidth, innerHeight);
  // 도형 효과(충격파 고리·빛살): 0에서 1까지 진행도 k를 받아 스스로 그린다
  shapes = shapes.filter(s => now - s.t0 < s.ms);
  for (const s of shapes) { if (now >= s.t0) { g.save(); s.draw(g, (now - s.t0) / s.ms, now); g.restore(); } }
  parts = parts.filter(p => p.life > 0 && p.y < innerHeight + 40);
  for (const p of parts) {
    p.life -= dt;
    p.vy += p.gravity * dt; p.vx *= Math.pow(p.drag, dt * 60); p.vy *= Math.pow(p.drag, dt * 60);
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt; p.flip += p.flipSpeed * dt;
    if (p.shape === 'spark') { // 불꽃: 날아가는 방향으로 길게 늘어진 빛줄기
      g.save();
      g.globalAlpha = Math.min(1, p.life / 0.5) * (p.twinkle ? 0.55 + 0.45 * Math.sin(now / 38 + p.rot) : 1);
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = p.color; g.lineWidth = p.size; g.lineCap = 'round';
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045); g.stroke();
      g.restore();
      continue;
    }
    g.save();
    g.globalAlpha = Math.min(1, p.life / 0.4);
    g.translate(p.x, p.y); g.rotate(p.rot);
    g.fillStyle = p.color;
    if (p.shape === 'star') {
      g.beginPath();
      for (let i = 0; i < 8; i++) { const r = i % 2 ? p.size * 0.22 : p.size * 0.6; const a = i * Math.PI / 4; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.fill();
    } else {
      g.scale(1, Math.cos(p.flip)); // 종이가 뒤집히는 느낌
      g.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
    }
    g.restore();
  }
  if (parts.length || shapes.length) raf = requestAnimationFrame(loop);
  else { raf = 0; g.clearRect(0, 0, innerWidth, innerHeight); }
}
function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }

const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

/** 한 점에서 터지는 색종이 */
export function burst(x, y, { count = 36, power = 520, shape = 'paper', colors = COLORS, up = 0.6 } = {}) {
  if (reduced()) count = Math.ceil(count / 4);
  ensure();
  for (let i = 0; i < count; i++) {
    const a = rand(0, Math.PI * 2), v = rand(0.25, 1) * power;
    parts.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * up, gravity: 1100, drag: 0.972,
      size: shape === 'star' ? rand(8, 16) : rand(7, 13), rot: rand(0, 6.3), spin: rand(-9, 9), flip: rand(0, 6.3), flipSpeed: rand(6, 16),
      color: colors[Math.floor(Math.random() * colors.length)], life: rand(1.1, 2.2), shape,
    });
  }
  kick();
}
export function burstAt(el, opts) { const [x, y] = center(el); burst(x, y, opts); }

/** 화면 위에서 쏟아지는 색종이 */
export function rain(ms = 1800, perTick = 7) {
  if (reduced()) return;
  ensure();
  const t0 = performance.now();
  const id = setInterval(() => {
    if (performance.now() - t0 > ms) return clearInterval(id);
    for (let i = 0; i < perTick; i++) {
      parts.push({
        x: rand(0, innerWidth), y: -20, vx: rand(-60, 60), vy: rand(120, 320), gravity: 260, drag: 0.995,
        size: rand(7, 13), rot: rand(0, 6.3), spin: rand(-7, 7), flip: rand(0, 6.3), flipSpeed: rand(5, 14),
        color: COLORS[Math.floor(Math.random() * COLORS.length)], life: rand(2.4, 3.6), shape: Math.random() < 0.15 ? 'star' : 'paper',
      });
    }
    kick();
  }, 50);
}

/** fromEl에서 toEl로 날아가는 "+N" */
export function flyText(text, fromEl, toEl, cls = '') {
  const [x0, y0] = center(fromEl), [x1, y1] = center(toEl);
  const el = document.createElement('div');
  el.className = `fx-fly ${cls}`;
  el.textContent = text;
  el.style.left = `${x0}px`; el.style.top = `${y0}px`;
  document.body.appendChild(el);
  const anim = el.animate([
    { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 },
    { transform: 'translate(-50%,-90%) scale(1.5)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%,-90%) scale(1.3)', opacity: 1, offset: 0.5 },
    { transform: `translate(calc(-50% + ${x1 - x0}px), calc(-50% + ${y1 - y0}px)) scale(.7)`, opacity: 0.2 },
  ], { duration: reduced() ? 300 : 850, easing: 'cubic-bezier(.3,.7,.3,1)' });
  return anim.finished.catch(() => {}).then(() => el.remove());
}

/** 숫자가 from에서 to로 올라간다 */
export function countUp(el, from, to, ms = 600, onTick) {
  if (from === to || reduced()) { el.textContent = to; return Promise.resolve(); }
  const t0 = performance.now();
  let shown = from;
  return new Promise(res => {
    const step = now => {
      const k = Math.min(1, (now - t0) / ms);
      const v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (v !== shown) { shown = v; el.textContent = v; onTick?.(v); }
      if (k < 1) requestAnimationFrame(step); else { el.textContent = to; res(); }
    };
    requestAnimationFrame(step);
  });
}

/** 가운데 큰 글자 알림 (예: "야추!") */
export function banner(text, { sub = '', big = false, ms = 1300, over = null } = {}) {
  const el = document.createElement('div');
  el.className = `fx-banner${big ? ' big' : ''}`;
  if (over) el.style.top = `${center(over)[1]}px`; // 이 요소(주사위 판) 한가운데에 띄운다
  el.setAttribute('role', 'status');
  const b = document.createElement('b'); b.textContent = text; el.appendChild(b);
  if (sub) { const s = document.createElement('span'); s.textContent = sub; el.appendChild(s); }
  document.body.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, ms);
}

/** 화면 전체가 한 번 번쩍 */
export function flash(color = '#FFF3C4', ms = 500, peak = 0.75) {
  if (reduced()) return;
  const el = document.createElement('div');
  el.className = 'fx-flash';
  el.style.background = color;
  document.body.appendChild(el);
  el.animate([{ opacity: peak }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }).finished.then(() => el.remove());
}

/** 요소를 한 번 튕기듯 강조 */
export function pop(el, cls = 'pop') { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

const GOLD = ['#FFE27A', '#FFF6D6', '#F2B63C', '#FFFFFF'];

/** 퍼져 나가는 충격파 고리 */
export function ring(x, y, { color = '#FFE9A8', maxR = 180, ms = 520, width = 10, delay = 0 } = {}) {
  if (reduced()) return;
  ensure();
  shapes.push({ t0: performance.now() + delay, ms, draw(c, k) {
    const e = 1 - Math.pow(1 - k, 3);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = (1 - k) * 0.9;
    c.strokeStyle = color; c.lineWidth = Math.max(1, width * (1 - k));
    c.beginPath(); c.arc(x, y, maxR * e, 0, Math.PI * 2); c.stroke();
  } });
  kick();
}

/** 한 점에서 천천히 도는 빛살 (큰 글자 뒤에 깐다) */
export function rays(x, y, { ms = 2600, r = Math.max(innerWidth, innerHeight) * 0.75, count = 14 } = {}) {
  if (reduced()) return;
  ensure();
  shapes.push({ t0: performance.now(), ms, draw(c, k, now) {
    const a = Math.min(1, k * 8) * Math.min(1, (1 - k) * 3);
    const grad = c.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,226,122,${0.5 * a})`); grad.addColorStop(0.5, `rgba(255,190,70,${0.16 * a})`); grad.addColorStop(1, 'rgba(255,190,70,0)');
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = grad;
    c.translate(x, y); c.rotate(now / 2400);
    for (let i = 0; i < count; i++) {
      c.rotate(Math.PI * 2 / count);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(r, -r * 0.085); c.lineTo(r, r * 0.085); c.closePath(); c.fill();
    }
  } });
  kick();
}

/** 불꽃놀이 한 발: 사방으로 퍼지는 빛줄기 + 반짝이는 잔불 */
export function firework(x, y, { count = 46, power = 430, colors = GOLD, delay = 0 } = {}) {
  if (reduced()) return;
  ensure();
  setTimeout(() => {
    ring(x, y, { maxR: power * 0.36, ms: 420, width: 5, color: colors[0] });
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.08, 0.08), v = power * rand(0.55, 1);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gravity: 240, drag: 0.94, size: rand(2, 3.6), rot: rand(0, 6.3), spin: 0, flip: 0, flipSpeed: 0,
        color: colors[i % colors.length], life: rand(0.9, 1.5), shape: 'spark', twinkle: i % 3 === 0 });
    }
    kick();
  }, delay);
}

/** 영화 같은 화면: 위아래 검은 띠 + 가장자리 어둡게. 슬로 모션·야추 연출 동안 켠다 */
let cineEl = null;
export function cine(on) {
  if (reduced()) return;
  if (!cineEl) { cineEl = document.createElement('div'); cineEl.className = 'fx-cine'; cineEl.innerHTML = '<i></i><i></i>'; document.body.appendChild(cineEl); void cineEl.offsetWidth; }
  cineEl.classList.toggle('on', on);
}

/** 야추 큰 글자: 글자가 하나씩 쾅쾅 찍힌다 */
export function title(text, { sub = '', ms = 2000, over = null, around = null } = {}) {
  const el = document.createElement('div');
  el.className = 'fx-title';
  if (over) el.style.top = `${center(over)[1]}px`;
  // around: 주사위 줄의 화면 위치. 큰 글자는 그 위에, 설명은 그 아래에 놓아 주사위를 가리지 않는다
  if (around) { el.classList.add('split'); el.style.top = `${Math.max(around.top - 12, 150)}px`; }
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', sub ? `${text} ${sub}` : text);
  const b = document.createElement('b');
  [...text].forEach((ch, i) => { const sp = document.createElement('span'); sp.textContent = ch; sp.style.animationDelay = `${i * 85}ms`; b.appendChild(sp); });
  el.appendChild(b);
  if (sub) {
    const p = document.createElement('p'); p.textContent = sub; p.style.animationDelay = `${text.length * 85 + 160}ms`;
    if (around) {
      const w = document.createElement('div'); w.className = 'fx-title-sub';
      w.style.top = `calc(100% + ${Math.round(around.bottom - around.top + 26)}px)`;
      w.appendChild(p); el.appendChild(w);
    } else el.appendChild(p);
  }
  document.body.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 420); }, ms);
}
