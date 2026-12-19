// 화면 효과 — 금가루, 금박 조각, 빛 번짐, 떠오르는 점수, 숫자 올라가기, 큰 글자 알림. 전부 코드로 그린다(이미지 없음).
// 색은 금·샴페인 한 계열만 쓴다(원목·천·금색 테마에 맞춘다. 여러 색 색종이는 쓰지 않는다).
const rand = (a, b) => a + Math.random() * (b - a);
const GOLD = ['#FFE7A3', '#F4C55C', '#FFF6DC', '#E0A93B', '#FFFFFF'];
const LEAF = ['#E9B949', '#F6D98A', '#C9973A', '#FBE7B0'];
const pick = a => a[Math.floor(Math.random() * a.length)];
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
  parts = parts.filter(p => p.life > 0 && p.y < innerHeight + 60);
  for (const p of parts) {
    if (p.wait > 0) { p.wait -= dt; continue; }
    p.life -= dt;
    const drag = Math.pow(p.drag, dt * 60);
    p.vy += p.gravity * dt; p.vx *= drag; p.vy *= drag;
    p.x += (p.vx + (p.sway ? Math.sin(now / 520 + p.rot) * p.sway : 0)) * dt; p.y += p.vy * dt;
    p.rot += p.spin * dt; p.flip += p.flipSpeed * dt;
    const k = 1 - p.life / p.life0;                                   // 0 → 1 진행도
    const fade = p.env ? Math.sin(Math.PI * Math.min(1, k)) : Math.min(1, p.life / 0.5); // env: 서서히 나타났다 사라진다
    g.save();
    if (p.shape === 'mote') {          // 금가루: 공중에 떠서 반짝이는 작은 빛 알갱이
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = fade * (p.alpha ?? 1) * (0.6 + 0.4 * Math.sin(now / p.tw + p.rot * 9));
      g.drawImage(dot(p.color), p.x - p.size * 2, p.y - p.size * 2, p.size * 4, p.size * 4);
    } else if (p.shape === 'bokeh') {  // 빛망울: 초점이 나간 조명처럼 크고 흐린 원
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = fade * p.alpha;
      g.drawImage(disc(), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    } else if (p.shape === 'glint') {  // 반짝임: 제자리에서 피었다 지는 가는 십자 빛
      const r = p.size * Math.sin(Math.PI * Math.min(1, k));
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.95;
      g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = p.color;
      g.beginPath();
      for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.07 : (i % 4 ? r * 0.62 : r), a = i * Math.PI / 4; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.fill();
      g.drawImage(dot('#FFFFFF'), -r * 0.5, -r * 0.5, r, r);
    } else if (p.shape === 'spark') {  // 불티: 날아가는 방향으로 가늘게 늘어진 빛줄기
      g.globalAlpha = fade;
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = p.color; g.lineWidth = p.size; g.lineCap = 'round';
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05); g.stroke();
    } else {                           // 금박 조각: 얇은 조각이 팔랑이며 내려오고, 정면을 볼 때 빛을 받아 번쩍인다
      const face = Math.cos(p.flip), lit = Math.abs(face) > 0.86;
      g.globalAlpha = fade * (lit ? 1 : 0.78);
      g.translate(p.x, p.y); g.rotate(p.rot); g.scale(1, face);
      g.fillStyle = lit ? '#FFF6DC' : p.color;
      if (lit) { g.shadowColor = 'rgba(255, 214, 120, .9)'; g.shadowBlur = 8; }
      const w = p.size, h = p.size * p.thin;
      g.beginPath(); g.moveTo(-w * 0.5, -h * 0.2); g.lineTo(-w * 0.1, -h * 0.5); g.lineTo(w * 0.5, -h * 0.1); g.lineTo(w * 0.22, h * 0.5); g.lineTo(-w * 0.38, h * 0.36); g.closePath(); g.fill();
    }
    g.restore();
  }
  if (parts.length || shapes.length) raf = requestAnimationFrame(loop);
  else { raf = 0; g.clearRect(0, 0, innerWidth, innerHeight); }
}
// 부드럽게 번지는 빛 점(색별로 한 번만 그려 두고 찍어 쓴다)
const dots = new Map();
function dot(color) {
  let c = dots.get(color);
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 48;
    const x = c.getContext('2d'), gr = x.createRadialGradient(24, 24, 0, 24, 24, 24);
    gr.addColorStop(0, '#FFFFFF'); gr.addColorStop(0.16, color); gr.addColorStop(0.42, color + '55'); gr.addColorStop(1, color + '00');
    x.fillStyle = gr; x.fillRect(0, 0, 48, 48);
    dots.set(color, c);
  }
  return c;
}
let discCv = null;
function disc() {
  if (!discCv) {
    discCv = document.createElement('canvas'); discCv.width = discCv.height = 96;
    const x = discCv.getContext('2d'), gr = x.createRadialGradient(48, 48, 0, 48, 48, 48);
    gr.addColorStop(0, 'rgba(255,214,130,.5)'); gr.addColorStop(0.7, 'rgba(255,206,110,.5)'); gr.addColorStop(0.88, 'rgba(255,224,150,.6)'); gr.addColorStop(1, 'rgba(255,220,140,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 96, 96);
  }
  return discCv;
}
const part = o => { const p = { vx: 0, vy: 0, gravity: 0, drag: 1, rot: rand(0, 6.3), spin: 0, flip: 0, flipSpeed: 0, wait: 0, ...o }; p.life0 = p.life; parts.push(p); };
const mote = o => part({ shape: 'mote', color: pick(GOLD), size: Math.random() < 0.16 ? rand(2.6, 4.2) : rand(0.9, 2.2), tw: rand(70, 190), sway: rand(6, 22), ...o });
const glint = o => part({ shape: 'glint', color: pick(GOLD), size: rand(9, 20), rot: rand(-0.25, 0.25), life: rand(0.45, 0.8), ...o });

function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }

const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

/**
 * 한 점에서 피어오르는 금가루. 처음엔 퍼져 나가다가 곧 느려져 공중에 떠서 반짝인다.
 * sparks: 함께 튀는 가는 불티 개수.
 */
export function burst(x, y, { count = 36, power = 520, up = 0.6, sparks = 0 } = {}) {
  if (reduced()) { count = Math.ceil(count / 4); sparks = 0; }
  ensure();
  for (let i = 0; i < count; i++) {
    const a = rand(0, Math.PI * 2), v = Math.pow(Math.random(), 0.7) * power;
    mote({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * up, gravity: rand(-26, 70), drag: 0.925, life: rand(1.1, 2.6) });
  }
  for (let i = 0; i < Math.ceil(count / 8); i++) {
    const a = rand(0, Math.PI * 2), r = rand(0.05, 0.3) * power;
    glint({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r - power * up * 0.18, wait: rand(0.05, 0.6) });
  }
  for (let i = 0; i < sparks; i++) {
    const a = rand(0, Math.PI * 2), v = power * rand(0.9, 1.7);
    part({ shape: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * up * 0.5, gravity: 500, drag: 0.93, size: rand(1, 2), color: pick(GOLD), life: rand(0.45, 0.9) });
  }
  kick();
}
export function burstAt(el, opts) { const [x, y] = center(el); burst(x, y, opts); }

/** 화면 가득 내려앉는 금가루 + 드문드문 팔랑이는 금박 조각 + 떠오르는 빛망울 */
export function rain(ms = 1800, amount = 7) {
  if (reduced()) return;
  ensure();
  const t0 = performance.now(), W = innerWidth, H = innerHeight;
  const id = setInterval(() => {
    if (performance.now() - t0 > ms) return clearInterval(id);
    for (let i = 0; i < amount * 0.45; i++) mote({ x: rand(0, W), y: rand(-10, H * 0.62), vx: rand(-10, 10), vy: rand(14, 60), gravity: 9, env: true, life: rand(1.6, 3.2) });
    if (Math.random() < amount * 0.07) part({ shape: 'leaf', x: rand(0, W), y: -14, vx: rand(-26, 26), vy: rand(50, 110), gravity: 90, drag: 0.985, sway: rand(24, 60),
      size: rand(6, 11), thin: rand(0.45, 0.8), spin: rand(-2.2, 2.2), flip: rand(0, 6.3), flipSpeed: rand(3, 7.5), color: pick(LEAF), life: rand(3.2, 4.6) });
    if (Math.random() < 0.3) part({ shape: 'bokeh', x: rand(0, W), y: rand(H * 0.15, H * 0.95), vx: rand(-8, 8), vy: rand(-26, -8), size: rand(12, 40), alpha: rand(0.05, 0.16), env: true, life: rand(1.8, 3.2) });
    if (Math.random() < 0.22) glint({ x: rand(W * 0.06, W * 0.94), y: rand(H * 0.08, H * 0.7), size: rand(7, 15) });
    kick();
  }, 50);
}

/** 한 구역 안 여기저기서 차례로 피는 반짝임 */
export function glints(x, y, w, h, { count = 10, ms = 1800, size = [10, 24] } = {}) {
  if (reduced()) return;
  ensure();
  for (let i = 0; i < count; i++) glint({ x: x + rand(0, w), y: y + rand(0, h), size: rand(size[0], size[1]), wait: rand(0, ms / 1000) });
  kick();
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

/** from(화면 좌표)에서 toEl 한가운데로 날아가는 금빛 알 — 주사위가 점수를 칸에 보태는 연출. 닿으면 작게 반짝인다 */
export function orb(from, toEl, ms = 230) {
  const [x1, y1] = center(toEl), dx = x1 - from.x, dy = y1 - from.y;
  const el = document.createElement('div');
  el.className = 'fx-orb';
  el.style.left = `${from.x}px`; el.style.top = `${from.y}px`;
  document.body.appendChild(el);
  const bow = Math.min(46, Math.hypot(dx, dy) * 0.22) * (dx >= 0 ? -1 : 1); // 살짝 휘어 날아간다
  const anim = el.animate([
    { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
    { transform: `translate(calc(-50% + ${dx * 0.4 + bow}px), calc(-50% + ${dy * 0.4}px)) scale(1.25)`, opacity: 1, offset: 0.4 },
    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.7)`, opacity: 1 },
  ], { duration: ms, easing: 'cubic-bezier(.45,0,.75,.6)' });
  return anim.finished.catch(() => {}).then(() => {
    el.remove();
    ensure();
    for (let i = 0; i < 4; i++) { const a = rand(0, Math.PI * 2), v = rand(30, 110); mote({ x: x1, y: y1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 0.88, life: rand(0.35, 0.7) }); }
    kick();
  });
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

/** 큰 글자 뒤에 까는 빛: 부드러운 빛 번짐 + 가로로 길게 뻗는 렌즈 빛줄기(영화 화면 느낌) */
export function glow(x, y, { ms = 2600, r = Math.min(innerWidth, innerHeight) * 0.62 } = {}) {
  if (reduced()) return;
  ensure();
  shapes.push({ t0: performance.now(), ms, draw(c, k, now) {
    const a = Math.min(1, k * 9) * Math.min(1, (1 - k) * 2.6), pulse = 1 + 0.05 * Math.sin(now / 260);
    c.globalCompositeOperation = 'lighter';
    c.translate(x, y);
    let gr = c.createRadialGradient(0, 0, 0, 0, 0, r * pulse);
    gr.addColorStop(0, `rgba(255,214,120,${0.42 * a})`); gr.addColorStop(0.45, `rgba(255,176,60,${0.13 * a})`); gr.addColorStop(1, 'rgba(255,176,60,0)');
    c.fillStyle = gr; c.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
    // 가로 빛줄기: 처음에 넓게 번쩍였다가 가늘게 남는다
    const L = innerWidth * (0.75 + 0.5 * Math.min(1, k * 5)), thick = 0.03 + 0.05 * Math.max(0, 1 - k * 4);
    c.scale(1, thick);
    gr = c.createRadialGradient(0, 0, 0, 0, 0, L);
    gr.addColorStop(0, `rgba(255,250,230,${0.95 * a})`); gr.addColorStop(0.25, `rgba(255,220,140,${0.5 * a})`); gr.addColorStop(1, 'rgba(255,200,100,0)');
    c.fillStyle = gr; c.fillRect(-L, -L, L * 2, L * 2);
  } });
  kick();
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
  [...text].forEach((ch, i) => { const sp = document.createElement('span'); sp.textContent = ch; sp.dataset.ch = ch; sp.style.animationDelay = `${i * 85}ms`; sp.style.setProperty('--i', i); b.appendChild(sp); });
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
