// 예비용 2D 주사위 판 — 3D(WebGL)를 쓸 수 없는 기기에서만 쓴다. Stage3D와 같은 사용법.
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const rand = (a, b) => a + Math.random() * (b - a);
const wait = ms => new Promise(r => setTimeout(r, ms));

export class Stage2D {
  constructor(container, { onImpact } = {}) {
    this.onImpact = onImpact || (() => {});
    this.onTap = () => {};
    this.rolling = false;
    const root = this.root = document.createElement('div');
    root.className = 'stage2d';
    root.innerHTML = '<div class="s2-keep"></div>';
    for (let i = 0; i < 5; i++) root.querySelector('.s2-keep').appendChild(document.createElement('i'));
    container.appendChild(root);
    this.dice = [];
    for (let i = 0; i < 5; i++) {
      const el = document.createElement('button');
      el.className = 's2-die';
      el.type = 'button';
      el.hidden = true;
      for (let k = 0; k < 9; k++) el.appendChild(document.createElement('i'));
      el.addEventListener('click', () => { if (!this.rolling && !this.lined) this.onTap(i); });
      root.appendChild(el);
      this.dice.push({ el, value: 0, kept: false, slot: -1, rest: null });
    }
  }
  resize() {}
  values() { return this.dice.map(d => d.value); }
  face(d, v) {
    d.el.setAttribute('aria-label', `주사위 ${v}`);
    d.el.classList.toggle('one', v === 1);
    [...d.el.children].forEach((p, k) => p.classList.toggle('on', PIPS[v].includes(k)));
  }
  move(d, x, y, rot) { d.el.style.transform = `translate(-50%,-50%) rotate(${rot}deg)`; d.el.style.left = `${x}%`; d.el.style.top = `${y}%`; }

  async roll(indices, power, { values = null } = {}) { // values: 서버가 정한 눈(굴리는 자리만 쓴다)
    this.rolling = true; this.lined = false;
    const order = [...indices].sort(() => Math.random() - 0.5);
    order.forEach((i, k) => {
      const d = this.dice[i];
      d.el.classList.remove('glow', 'soft', 'hop', 'punch');
      const x = (k + 0.5) / order.length * 80 + 10 + rand(-1, 1), y = (k % 2 ? 48 : 74) + rand(-4, 4), rot = rand(-20, 20);
      d.rest = { x, y, rot };
      d.el.hidden = false;
      d.el.style.transition = 'none';
      this.move(d, 50 + rand(-10, 10), 190, rand(-360, 360));
      void d.el.offsetWidth;
      d.el.style.transition = `left .55s cubic-bezier(.2,.8,.3,1) ${k * 40}ms, top .55s cubic-bezier(.3,1.5,.5,1) ${k * 40}ms, transform .55s ease-out ${k * 40}ms`;
      this.move(d, x, y, rot);
      setTimeout(() => this.onImpact(9, 'floor'), 380 + k * 40);
    });
    const flick = setInterval(() => order.forEach(i => this.face(this.dice[i], 1 + Math.floor(Math.random() * 6))), 70);
    const fromServer = values && typeof values.then === 'function'; // 눈을 기다리는 동안에도 주사위는 바로 굴러간다
    if (fromServer) [values] = await Promise.all([values.then(v => v, () => null), wait(620 + order.length * 40)]);
    else await wait(620 + order.length * 40);
    clearInterval(flick);
    if (fromServer && !Array.isArray(values)) { // 눈을 받지 못했다: 굴림을 없던 일로
      for (const i of order) this.dice[i].el.hidden = true;
      this.rolling = false;
      return null;
    }
    for (const i of order) { const d = this.dice[i]; d.value = values && values[i] >= 1 && values[i] <= 6 ? values[i] : 1 + Math.floor(Math.random() * 6); this.face(d, d.value); }
    this.rolling = false;
    return this.values();
  }
  setKept(i, kept) {
    const d = this.dice[i];
    if (d.kept === kept || !d.value) return;
    d.kept = kept;
    d.el.style.transition = 'left .28s ease, top .28s ease, transform .28s ease';
    if (kept) {
      const used = new Set(this.dice.filter(x => x.kept && x !== d).map(x => x.slot));
      d.slot = [0, 1, 2, 3, 4].find(s => !used.has(s));
      this.move(d, 14 + d.slot * 18, 15, 0);
    } else { d.slot = -1; this.move(d, d.rest.x, d.rest.y, d.rest.rot); }
  }
  /** 점수 적을 때: 눈 순서대로 위쪽 띠에 한 줄로. false면 제자리로 */
  lineUp(on) {
    if (this.lined === on) return;
    this.lined = on;
    const shown = this.dice.filter(d => d.value);
    for (const d of shown) d.el.style.transition = 'left .3s ease, top .3s ease, transform .3s ease';
    if (on) [...shown].sort((a, b) => a.value - b.value).forEach((d, k) => this.move(d, 14 + k * 18, 15, 0));
    else for (const d of shown) { if (d.kept) this.move(d, 14 + d.slot * 18, 15, 0); else this.move(d, d.rest.x, d.rest.y, d.rest.rot); }
  }
  keepBottomPx() { return this.root.offsetTop + this.root.offsetHeight * 0.3; }
  // 조합 알아보기·점수 보태기 연출(3D 판과 같은 사용법)
  mark(indices = [], { soft = false, hop = false, onHop } = {}) {
    const on = new Set(indices);
    this.dice.forEach((d, i) => { d.el.classList.toggle('glow', on.has(i) && !!d.value); d.el.classList.toggle('soft', soft); d.el.classList.remove('hop'); });
    if (!hop) return;
    indices.map(i => this.dice[i]).filter(d => d.value).sort((a, b) => parseFloat(a.el.style.left) - parseFloat(b.el.style.left))
      .forEach((d, k) => setTimeout(() => { if (this.rolling || this.lined || !d.value) return; onHop?.(k); void d.el.offsetWidth; d.el.classList.add('hop'); }, 60 + k * 62));
  }
  punch(i) { const el = this.dice[i]?.el; if (!el) return; el.classList.remove('punch'); void el.offsetWidth; el.classList.add('punch'); }
  screenPos(i) { const d = this.dice[i]; if (!d?.value) return null; const r = d.el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  async clear() {
    this.lined = false;
    for (const d of this.dice) { d.el.hidden = true; d.el.classList.remove('glow', 'soft', 'hop', 'punch'); d.value = 0; d.kept = false; d.slot = -1; }
  }
  place(values, kept) {
    this.lined = false;
    this.dice.forEach((d, i) => {
      d.value = values[i]; d.kept = false; d.slot = -1;
      d.rest = { x: 14 + i * 18, y: 55 + (i % 2) * 14, rot: rand(-15, 15) };
      d.el.hidden = false; d.el.style.transition = 'none';
      this.face(d, values[i]);
      this.move(d, d.rest.x, d.rest.y, d.rest.rot);
    });
    kept.forEach((k, i) => { if (k) this.setKept(i, true); });
  }
}
