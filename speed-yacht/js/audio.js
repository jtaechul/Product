// 소리 엔진 — 효과음과 배경음악을 모두 Web Audio로 합성한다(음원 파일 없음).
// 브라우저 정책상 첫 터치 이후에만 소리가 나므로 unlock()을 터치 핸들러에서 부른다.

const LS_KEY = 'sy.sound'; // 'on' | 'off'

let ctx = null, master = null, sfxBus = null, musicBus = null, reverb = null, noiseBuf = null;
let enabled = localStorage.getItem(LS_KEY) !== 'off';
let lastImpact = 0;

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = enabled ? 1 : 0;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);

  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0.34; musicBus.connect(master);

  // 잔향: 감쇠하는 잡음으로 만든 임펄스 (카페 같은 따뜻한 울림)
  const len = Math.floor(ctx.sampleRate * 1.6);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  reverb = ctx.createConvolver(); reverb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.22;
  reverb.connect(wet).connect(master);

  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return true;
}

export function unlock() {
  if (!ensure()) return;
  if (ctx.state === 'suspended') ctx.resume();
}
export function isEnabled() { return enabled; }
export function setEnabled(on) {
  enabled = on;
  localStorage.setItem(LS_KEY, on ? 'on' : 'off');
  if (!ensure()) return;
  master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.03);
  if (on) { unlock(); if (music.wanted) music.start(); } else music.pause();
}

// ---------- 합성 기본기 ----------
function tone({ freq, type = 'sine', t = 0, dur = 0.3, gain = 0.2, attack = 0.005, slideTo = null, bus = sfxBus, send = 0 }) {
  const t0 = ctx.currentTime + t;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(bus);
  if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(reverb); }
  o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise({ t = 0, dur = 0.06, gain = 0.2, freq = 3000, q = 1.2, type = 'bandpass', bus = sfxBus, send = 0 }) {
  const t0 = ctx.currentTime + t;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g); g.connect(bus);
  if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(reverb); }
  src.start(t0, Math.random() * 0.9); src.stop(t0 + dur + 0.05);
}
const ready = () => enabled && ensure() && ctx.state === 'running';

// ---------- 효과음 ----------
export const sfx = {
  /** 주사위 충돌. v: 충돌 속도, kind: 'die' | 'wall' | 'floor' */
  impact(v, kind) {
    if (!ready()) return;
    const now = performance.now();
    if (now - lastImpact < 18) return; // 한꺼번에 너무 많이 겹치지 않게
    lastImpact = now;
    const vol = Math.min(1, v / 14);
    if (vol < 0.04) return;
    const jitter = 0.85 + Math.random() * 0.3;
    if (kind === 'die') { // 딱딱한 플라스틱끼리 — 높고 짧은 "딱"
      noise({ dur: 0.035, gain: 0.5 * vol, freq: 4200 * jitter, q: 2.5 });
      tone({ freq: 2100 * jitter, type: 'triangle', dur: 0.03, gain: 0.16 * vol });
    } else if (kind === 'wall') { // 나무 테두리 — 중간 높이 "똑"
      noise({ dur: 0.05, gain: 0.42 * vol, freq: 1700 * jitter, q: 1.8, send: 0.2 });
      tone({ freq: 420 * jitter, type: 'triangle', dur: 0.07, gain: 0.26 * vol, slideTo: 260 });
    } else { // 천 깔린 바닥 — 낮고 둔한 "툭"
      noise({ dur: 0.06, gain: 0.36 * vol, freq: 900 * jitter, q: 0.9 });
      tone({ freq: 170 * jitter, dur: 0.09, gain: 0.5 * vol, slideTo: 90 });
    }
  },
  /** 던질 때 손에서 흔드는 소리 + 바람 */
  throwDice() {
    if (!ready()) return;
    for (let i = 0; i < 5; i++) noise({ t: i * 0.035, dur: 0.03, gain: 0.16, freq: 3600 + Math.random() * 1500, q: 3 });
    noise({ t: 0.12, dur: 0.22, gain: 0.07, freq: 700, q: 0.5 });
  },
  keep(on) {
    if (!ready()) return;
    noise({ dur: 0.03, gain: 0.22, freq: 2400, q: 2 });
    tone({ freq: on ? 620 : 520, type: 'triangle', dur: 0.09, gain: 0.2, slideTo: on ? 930 : 390, send: 0.2 });
  },
  select() {
    if (!ready()) return;
    noise({ dur: 0.04, gain: 0.12, freq: 5200, q: 1 });
    tone({ freq: 880, dur: 0.07, gain: 0.1 });
  },
  tap() { if (ready()) tone({ freq: 520, type: 'triangle', dur: 0.05, gain: 0.12 }); },
  /** 점수표 종이가 올라오고 내려가는 소리 */
  paper(up = true) {
    if (!ready()) return;
    noise({ dur: 0.22, gain: 0.11, freq: up ? 2600 : 1500, q: 0.6 });
    noise({ t: 0.05, dur: 0.16, gain: 0.07, freq: up ? 5200 : 900, q: 0.8, type: 'highpass' });
  },
  /** 점수 적기: 연필 긋는 소리 + 점수가 클수록 풍성한 화음 */
  score(points) {
    if (!ready()) return;
    for (let i = 0; i < 3; i++) noise({ t: i * 0.05, dur: 0.06, gain: 0.1, freq: 3800 + i * 500, q: 0.7, type: 'highpass' });
    if (points <= 0) { // 0점: 살짝 아쉬운 소리
      tone({ t: 0.12, freq: 330, type: 'triangle', dur: 0.18, gain: 0.16, slideTo: 250, send: 0.3 });
      tone({ t: 0.3, freq: 247, type: 'triangle', dur: 0.3, gain: 0.16, slideTo: 196, send: 0.3 });
      return;
    }
    const scale = [523.25, 659.25, 783.99, 1046.5, 1318.5]; // C 장조 아르페지오
    const n = points >= 30 ? 5 : points >= 20 ? 4 : points >= 10 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      tone({ t: 0.14 + i * 0.07, freq: scale[i], dur: 0.5, gain: 0.16, send: 0.5 });
      tone({ t: 0.14 + i * 0.07, freq: scale[i] * 2, dur: 0.25, gain: 0.05 });
    }
  },
  /** 연속·3+2 등 큰 조합이 나왔을 때 */
  combo() {
    if (!ready()) return;
    [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => {
      tone({ t: i * 0.06, freq: f, type: 'triangle', dur: 0.4, gain: 0.14, send: 0.5 });
    });
  },
  /** 야추: 팡파르 */
  yacht() {
    if (!ready()) return;
    const brass = (f, t, dur, g = 0.14) => {
      tone({ t, freq: f, type: 'sawtooth', dur, gain: g, attack: 0.02, send: 0.5 });
      tone({ t, freq: f * 1.005, type: 'square', dur, gain: g * 0.35, attack: 0.02 });
      tone({ t, freq: f / 2, type: 'triangle', dur, gain: g * 0.7, attack: 0.02 });
    };
    brass(523.25, 0, 0.16); brass(523.25, 0.17, 0.16); brass(523.25, 0.34, 0.16);
    brass(659.25, 0.51, 0.3); brass(587.33, 0.82, 0.16);
    [523.25, 659.25, 783.99, 1046.5].forEach(f => brass(f, 1.0, 1.4, 0.1));
    for (let i = 0; i < 14; i++) tone({ t: 1.0 + i * 0.06, freq: 1568 + Math.random() * 2000, dur: 0.25, gain: 0.05, send: 0.6 });
    tone({ t: 1.0, freq: 110, dur: 0.5, gain: 0.5, slideTo: 45 });
    noise({ t: 1.0, dur: 0.9, gain: 0.18, freq: 6500, q: 0.4, type: 'highpass', send: 0.5 });
  },
  /** 게임 끝 */
  gameOver(isBest) {
    if (!ready()) return;
    const seq = isBest ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568] : [523.25, 659.25, 783.99, 1046.5];
    seq.forEach((f, i) => {
      tone({ t: i * 0.12, freq: f, type: 'triangle', dur: 0.6, gain: 0.16, send: 0.6 });
      tone({ t: i * 0.12, freq: f / 2, dur: 0.6, gain: 0.1 });
    });
    const end = seq.length * 0.12;
    [seq.at(-1), seq.at(-1) * 1.26, seq.at(-1) * 1.5].forEach(f => tone({ t: end, freq: f / 2, type: 'triangle', dur: 1.6, gain: 0.12, send: 0.7 }));
  },
  /** 숫자 올라가는 틱 */
  tick() { if (ready()) tone({ freq: 1500, dur: 0.025, gain: 0.05 }); },
};

// ---------- 배경음악: 느긋한 재즈 카페 루프 (2-5-1-6) ----------
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
const BPM = 84;
const BEAT = 60 / BPM;
const BARS = [
  { chord: [62, 65, 69, 72, 76], bass: [38, 45, 41, 44] },  // Dm9
  { chord: [59, 65, 69, 71, 76], bass: [43, 47, 50, 49] },  // G13
  { chord: [60, 64, 67, 71, 74], bass: [48, 52, 55, 52] },  // Cmaj9
  { chord: [61, 67, 70, 73, 77], bass: [45, 49, 52, 39] },  // A7(b13)
];
const MELODY_POOL = [72, 74, 76, 79, 81, 84, 86];

export const music = {
  wanted: false, timer: null, nextBar: 0, bar: 0,
  start() {
    this.wanted = true;
    if (!ready() || this.timer) return;
    this.nextBar = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 120);
    this.schedule();
  },
  pause() { clearInterval(this.timer); this.timer = null; },
  stop() { this.wanted = false; this.pause(); },
  schedule() {
    if (!ctx || ctx.state !== 'running') return;
    while (this.nextBar < ctx.currentTime + 0.5) {
      this.playBar(BARS[this.bar % BARS.length], this.nextBar - ctx.currentTime, this.bar);
      this.nextBar += BEAT * 4;
      this.bar++;
    }
  },
  playBar(b, t, index) {
    const swing = BEAT * 0.62;
    // 전기 피아노 화음: 1박, 그리고 2박 뒤 엇박
    const comp = (at, dur, g) => b.chord.forEach((n, i) => {
      const f = midi(n);
      tone({ t: t + at + i * 0.012, freq: f, dur, gain: g, attack: 0.012, bus: musicBus, send: 0.5 });
      tone({ t: t + at + i * 0.012, freq: f * 2, type: 'triangle', dur: dur * 0.4, gain: g * 0.18, bus: musicBus });
    });
    comp(0, BEAT * 1.9, 0.075);
    comp(BEAT * 2 + swing, BEAT * 1.2, 0.055);
    // 워킹 베이스
    b.bass.forEach((n, i) => {
      tone({ t: t + i * BEAT, freq: midi(n), type: 'triangle', dur: BEAT * 0.9, gain: 0.2, attack: 0.01, bus: musicBus });
      tone({ t: t + i * BEAT, freq: midi(n) * 2, dur: BEAT * 0.3, gain: 0.04, bus: musicBus });
    });
    // 브러시 드럼: 2·4박 스네어, 스윙 하이햇, 1박 부드러운 킥
    tone({ t, freq: 95, dur: 0.16, gain: 0.22, slideTo: 48, bus: musicBus });
    for (let i = 0; i < 4; i++) {
      noise({ t: t + i * BEAT, dur: 0.05, gain: 0.035, freq: 8000, q: 0.6, type: 'highpass', bus: musicBus });
      noise({ t: t + i * BEAT + swing, dur: 0.03, gain: 0.02, freq: 9000, q: 0.6, type: 'highpass', bus: musicBus });
      if (i % 2 === 1) noise({ t: t + i * BEAT, dur: 0.16, gain: 0.05, freq: 2200, q: 0.5, bus: musicBus, send: 0.3 });
    }
    // 비브라폰 멜로디: 가끔, 화음 구성음 위주로 띄엄띄엄
    if (index % 2 === 1 || Math.random() < 0.35) {
      let at = Math.random() < 0.5 ? 0 : swing;
      const count = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count && at < BEAT * 3.6; i++) {
        const n = MELODY_POOL[Math.floor(Math.random() * MELODY_POOL.length)];
        tone({ t: t + at, freq: midi(n), dur: 1.3, gain: 0.07, attack: 0.004, bus: musicBus, send: 0.8 });
        tone({ t: t + at, freq: midi(n) * 4, dur: 0.25, gain: 0.012, bus: musicBus });
        at += [swing, BEAT, BEAT + swing][Math.floor(Math.random() * 3)];
      }
    }
  },
};

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) { music.pause(); ctx.suspend(); }
  else if (enabled) ctx.resume().then(() => { if (music.wanted) music.start(); });
});
