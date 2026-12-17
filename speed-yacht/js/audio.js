// 소리 엔진 — 효과음과 배경음악을 모두 Web Audio로 합성한다(음원 파일 없음).
// 브라우저 정책상 첫 터치 이후에만 소리가 나므로 unlock()을 터치 핸들러에서 부른다.

const LS_KEY = 'sy.sound'; // 'on' | 'off'

let ctx = null, master = null, sfxBus = null, chimeBus = null, musicBus = null, reverb = null, noiseBuf = null;
let enabled = localStorage.getItem(LS_KEY) !== 'off';
let lastImpact = 0;
const MUSIC_GAIN = 0.34;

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
  chimeBus = ctx.createGain(); chimeBus.gain.value = 0.62; chimeBus.connect(master); // 화음 알림음은 주사위 소리보다 크지 않게
  musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_GAIN; musicBus.connect(master);

  // 잔향: 감쇠하는 잡음으로 만든 임펄스 (카페 같은 따뜻한 울림)
  const len = Math.floor(ctx.sampleRate * 1.6);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  reverb = ctx.createConvolver(); reverb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.24;
  const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 5200; // 울림은 부드럽게(쇳소리 제거)
  reverb.connect(warm).connect(wet).connect(master);

  // 소리 장치가 다시 돌기 시작하면(다른 창·앱에서 돌아온 뒤 등) 배경음악도 이어서 튼다
  ctx.addEventListener('statechange', () => {
    if (ctx.state === 'running') { if (enabled && music.wanted && !document.hidden) music.start(); }
    else music.pause();
  });
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return true;
}

/** 소리 장치를 깨운다. 'suspended'뿐 아니라 아이폰에서 다른 앱에 다녀온 뒤의 'interrupted' 상태도 깨워야 한다 */
export function unlock() {
  if (!ensure()) return;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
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
const midi = n => 440 * Math.pow(2, (n - 69) / 12);

/**
 * 비브라폰(말렛) 한 음 — 알림음의 기본 악기. 삑삑거리는 전자음 대신, 부드럽게 때리고 길게 울리는 소리.
 * 기음 + 4배음(금속판 특유의 맑은 울림, 빨리 사라짐) + 아주 짧은 타격음.
 * warm: 살짝 어긋난 음을 겹쳐 전기 피아노처럼 도톰하게.
 */
function mallet({ note, t = 0, gain = 0.1, dur = 1.4, bright = 1, send = 0.45, warm = false, bus = chimeBus }) {
  const t0 = ctx.currentTime + t, f = midi(note);
  const out = ctx.createGain();
  out.connect(bus);
  if (send) { const sg = ctx.createGain(); sg.gain.value = send; out.connect(sg).connect(reverb); }
  const partial = (mult, g, d, detune = 0) => {
    if (f * mult > 9000 || g <= 0) return;
    const o = ctx.createOscillator(), e = ctx.createGain();
    o.frequency.value = f * mult; o.detune.value = detune;
    e.gain.setValueAtTime(0, t0);
    e.gain.linearRampToValueAtTime(g, t0 + 0.004);
    e.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
    o.connect(e).connect(out);
    o.start(t0); o.stop(t0 + d + 0.05);
  };
  partial(1, gain, dur);
  partial(4, gain * 0.2 * bright, dur * 0.3);
  partial(10, gain * 0.05 * bright, 0.06);
  if (warm) partial(1, gain * 0.55, dur * 0.9, 7);
}
/** 화음을 손으로 훑듯 빠르게 차례로 울린다(또박또박 올라가는 전자 아르페지오와 달리 한 덩어리로 들린다) */
function strum(notes, { t = 0, gap = 0.03, gain = 0.1, dur = 1.6, bright = 1, send = 0.5, warm = false } = {}) {
  notes.forEach((n, i) => mallet({ note: n, t: t + i * gap, gain: gain * (i === notes.length - 1 ? 1.15 : 1), dur, bright, send, warm }));
}
/** 낮은 받침음(콘트라베이스 느낌). 폰 스피커에서도 들리도록 한 옥타브 위 배음을 섞는다 */
function bass(note, { t = 0, dur = 1.2, gain = 0.2 } = {}) {
  tone({ t, freq: midi(note), dur, gain, attack: 0.012, bus: chimeBus });
  tone({ t, freq: midi(note + 12), type: 'triangle', dur: dur * 0.7, gain: gain * 0.35, attack: 0.012, bus: chimeBus });
}
/** 심벌을 살살 문지르는 듯 차오르는 소리 */
function swell({ t = 0, rise = 0.5, fall = 0.9, gain = 0.09, freq = 6000 } = {}) {
  const t0 = ctx.currentTime + t;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + rise);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + rise + fall);
  src.connect(f).connect(g); g.connect(chimeBus);
  const sg = ctx.createGain(); sg.gain.value = 0.5; g.connect(sg).connect(reverb);
  src.start(t0, Math.random() * 0.9); src.stop(t0 + rise + fall + 0.05);
}
/** 중요한 효과음이 나는 동안 배경음악을 잠깐 줄인다 */
function duck(sec) {
  const now = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(now);
  musicBus.gain.setTargetAtTime(MUSIC_GAIN * 0.25, now, 0.08);
  musicBus.gain.setTargetAtTime(MUSIC_GAIN, now + sec, 0.6);
}
const PENTA = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96]; // 도레미솔라 — 어떤 화음과도 부딪히지 않는다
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
  /** 주사위를 남기는 자리로 옮기거나 되돌릴 때: 나무에 놓는 "톡" + 낮게 깔리는 한 음 */
  keep(on) {
    if (!ready()) return;
    noise({ dur: 0.03, gain: 0.2, freq: 2400, q: 2 });
    tone({ freq: 210, dur: 0.06, gain: 0.14, slideTo: 150 });
    mallet({ note: on ? 74 : 67, gain: 0.1, dur: 0.45, bright: 0.6, send: 0.3 });
  },
  /** 점수표 칸 고르기 */
  select() {
    if (!ready()) return;
    noise({ dur: 0.03, gain: 0.07, freq: 4500, q: 1 });
    mallet({ note: 76, gain: 0.12, dur: 0.5, send: 0.3 });
  },
  /** 버튼: 나무를 가볍게 두드리는 소리(삑 소리 대신) */
  tap() {
    if (!ready()) return;
    noise({ dur: 0.025, gain: 0.1, freq: 1900, q: 1.5 });
    tone({ freq: 240, dur: 0.05, gain: 0.12, slideTo: 165 });
  },
  /** 점수표 종이가 올라오고 내려가는 소리 */
  paper(up = true) {
    if (!ready()) return;
    noise({ dur: 0.22, gain: 0.11, freq: up ? 2600 : 1500, q: 0.6 });
    noise({ t: 0.05, dur: 0.16, gain: 0.07, freq: up ? 5200 : 900, q: 0.8, type: 'highpass' });
  },
  /** 점수 적기: 연필 긋는 소리 + 점수가 클수록 풍성한 화음(비브라폰) */
  score(points) {
    if (!ready()) return;
    for (let i = 0; i < 3; i++) noise({ t: i * 0.05, dur: 0.06, gain: 0.1, freq: 3800 + i * 500, q: 0.7, type: 'highpass' });
    const t = 0.14;
    if (points <= 0) { // 0점: 낮고 조용한 두 음으로 살짝 아쉽게
      strum([57, 60], { t, gap: 0, gain: 0.1, dur: 0.9, bright: 0.3, send: 0.4 });
      mallet({ note: 55, t: t + 0.24, gain: 0.1, dur: 1.1, bright: 0.3, send: 0.4 });
    } else if (points < 10) {
      strum([67, 72], { t, gap: 0.07, gain: 0.14, dur: 0.9 });
    } else if (points < 20) {
      strum([64, 67, 72, 74], { t, gap: 0.035, gain: 0.12, dur: 1.2 });
    } else if (points < 30) {
      strum([60, 64, 67, 71, 74], { t, gap: 0.032, gain: 0.1, dur: 1.5 });
      mallet({ note: 86, t: t + 0.22, gain: 0.045, dur: 1.0, send: 0.7 });
    } else {
      bass(48, { t, dur: 1.4, gain: 0.16 });
      strum([60, 64, 69, 74, 79], { t, gap: 0.03, gain: 0.11, dur: 1.9 });
      mallet({ note: 84, t: t + 0.2, gain: 0.05, dur: 1.2, send: 0.7 });
      mallet({ note: 88, t: t + 0.32, gain: 0.045, dur: 1.2, send: 0.7 });
    }
  },
  /** 큰 조합이 나왔을 때·보너스를 받았을 때: 화음 두 개가 "차-란" */
  combo() {
    if (!ready()) return;
    swell({ rise: 0.2, fall: 0.5, gain: 0.05 });
    strum([62, 65, 69, 72, 76], { gap: 0.022, gain: 0.08, dur: 0.7, bright: 0.8 });
    strum([64, 67, 71, 74, 79], { t: 0.24, gap: 0.026, gain: 0.1, dur: 1.6 });
    mallet({ note: 84, t: 0.42, gain: 0.05, dur: 1.2, send: 0.7 });
  },
  /** 야추: 쓸어 올리는 글리산도 → 크게 울리는 화음 → 반짝이는 잔음 (나팔 팡파르 대신) */
  yacht() {
    if (!ready()) return;
    duck(3.4);
    swell({ rise: 0.55, fall: 1.4, gain: 0.1 });
    PENTA.forEach((n, i) => mallet({ note: n, t: i * 0.033, gain: 0.04 + i * 0.0022, dur: 0.5, bright: 0.8, send: 0.6 }));
    const hit = 0.56;
    tone({ t: hit, freq: 110, dur: 0.45, gain: 0.4, slideTo: 50 }); // 가슴을 치는 낮은 울림
    bass(48, { t: hit, dur: 2.2, gain: 0.2 });
    strum([60, 64, 67, 69, 74, 76, 79, 84], { t: hit, gap: 0.02, gain: 0.11, dur: 2.8, warm: true, send: 0.6 });
    mallet({ note: 91, t: hit + 0.42, gain: 0.06, dur: 1.6, send: 0.8 });
    mallet({ note: 96, t: hit + 0.62, gain: 0.055, dur: 1.8, send: 0.8 });
    for (let i = 0; i < 12; i++) {
      mallet({ note: PENTA[8 + Math.floor(Math.random() * 8)] + 12 * (i % 2), t: hit + 0.8 + i * 0.1 + Math.random() * 0.05, gain: 0.028, dur: 0.9, bright: 0.5, send: 0.9 });
    }
  },
  /** 게임 끝: 재즈 카페풍 마침 화음. 최고 기록이면 2-5-1 진행에 반짝임을 얹는다 */
  gameOver(isBest) {
    if (!ready()) return;
    duck(isBest ? 4.2 : 3.2);
    if (!isBest) { // 차분하게: 파 화음 → 도 화음, 끝에 맑은 두 음
      bass(41, { dur: 0.7, gain: 0.16 });
      strum([53, 57, 60, 64, 67], { gap: 0.03, gain: 0.085, dur: 1.3, warm: true, bright: 0.7 });
      bass(48, { t: 0.62, dur: 2.2, gain: 0.18 });
      strum([55, 59, 62, 64, 67, 74], { t: 0.62, gap: 0.034, gain: 0.095, dur: 2.8, warm: true });
      mallet({ note: 79, t: 1.05, gain: 0.06, dur: 1.6, send: 0.7 });
      mallet({ note: 84, t: 1.32, gain: 0.055, dur: 2.0, send: 0.8 });
      return;
    }
    // 최고 기록: 레단조9 → 솔13 → 도6/9
    bass(50, { dur: 0.5, gain: 0.16 });
    strum([57, 60, 64, 65, 69], { gap: 0.026, gain: 0.085, dur: 1.0, warm: true, bright: 0.7 });
    mallet({ note: 81, t: 0.1, gain: 0.06, dur: 0.8, send: 0.6 });
    bass(43, { t: 0.44, dur: 0.5, gain: 0.16 });
    strum([53, 59, 64, 69, 71], { t: 0.44, gap: 0.026, gain: 0.085, dur: 1.0, warm: true, bright: 0.7 });
    mallet({ note: 83, t: 0.54, gain: 0.06, dur: 0.8, send: 0.6 });
    swell({ t: 0.5, rise: 0.4, fall: 1.6, gain: 0.08 });
    PENTA.slice(5).forEach((n, i) => mallet({ note: n, t: 0.56 + i * 0.03, gain: 0.03 + i * 0.002, dur: 0.45, bright: 0.8, send: 0.6 }));
    const end = 0.9;
    bass(48, { t: end, dur: 2.6, gain: 0.2 });
    strum([55, 60, 64, 69, 74, 79, 84], { t: end, gap: 0.024, gain: 0.105, dur: 3.2, warm: true, send: 0.6 });
    mallet({ note: 88, t: end + 0.4, gain: 0.06, dur: 1.8, send: 0.8 });
    mallet({ note: 91, t: end + 0.62, gain: 0.055, dur: 2.0, send: 0.8 });
    mallet({ note: 96, t: end + 0.9, gain: 0.05, dur: 2.2, send: 0.9 });
  },
  /** 숫자 올라가는 소리: 연필 끝으로 톡톡 치는 정도로 아주 작게 */
  tick() { if (ready()) noise({ dur: 0.014, gain: 0.2, freq: 3200, q: 1.2 }); },
};

// ---------- 배경음악: 느긋한 재즈 카페 루프 (2-5-1-6) ----------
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

// 다른 창·앱으로 나가면 소리를 멈추고, 돌아오면 다시 켠다.
// 브라우저가 돌아온 직후의 재개를 막는 경우가 있어(사용자 터치가 있어야 허용), 화면을 처음 건드릴 때도 다시 깨운다.
function wake() {
  if (!ctx || !enabled || document.hidden) return;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  else if (music.wanted) music.start();
}
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) { music.pause(); ctx.suspend().catch(() => {}); }
  else wake();
});
addEventListener('pageshow', wake);
addEventListener('focus', wake);
for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(ev, wake, { capture: true, passive: true });
