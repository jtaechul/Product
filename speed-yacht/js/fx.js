// 화면 효과 — 색종이, 떠오르는 점수, 숫자 올라가기, 큰 글자 알림. 전부 코드로 그린다(이미지 없음).
const rand = (a, b) => a + Math.random() * (b - a);
const COLORS = ['#E2553D', '#F2B63C', '#3F7FBF', '#5BA86B', '#F6EFDF', '#E58FA8'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let cv = null, g = null, parts = [], raf = 0, last = 0;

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
  parts = parts.filter(p => p.life > 0 && p.y < innerHeight + 40);
  for (const p of parts) {
    p.life -= dt;
    p.vy += p.gravity * dt; p.vx *= Math.pow(p.drag, dt * 60); p.vy *= Math.pow(p.drag, dt * 60);
    p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt; p.flip += p.flipSpeed * dt;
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
  if (parts.length) raf = requestAnimationFrame(loop);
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
export function flash(color = '#FFF3C4') {
  if (reduced()) return;
  const el = document.createElement('div');
  el.className = 'fx-flash';
  el.style.background = color;
  document.body.appendChild(el);
  el.animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 500, easing: 'ease-out' }).finished.then(() => el.remove());
}

/** 요소를 한 번 튕기듯 강조 */
export function pop(el, cls = 'pop') { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
