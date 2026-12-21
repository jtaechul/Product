// 소리 엔진 — 효과음과 배경음악을 모두 Web Audio로 합성한다(음원 파일 없음).
// 브라우저 정책상 첫 터치 이후에만 소리가 나므로 unlock()을 터치 핸들러에서 부른다.

const LS_KEY = 'sy.sound'; // 'on' | 'off'

let ctx = null, master = null, sfxBus = null, chimeBus = null, musicBus = null, partyBus = null, reverb = null, noiseBuf = null;
let enabled = localStorage.getItem(LS_KEY) !== 'off';
let lastImpact = 0;
let slowMo = false;        // 슬로 모션 중: 부딪히는 소리를 낮고 크게, 길게 울린다
let tense = null;          // 긴장 구간에 깔리는 소리(차오르는 바람·심장 박동)
let partyTimer = 0;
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
  partyBus = ctx.createGain(); partyBus.gain.value = 0.5; partyBus.connect(master); // 야추 축하 음악(평소 배경음악과 따로 켜고 끈다)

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
    if (slowMo) { // 슬로 모션: 한 번 한 번이 묵직하게 — 낮게 깔리는 울림 + 길게 늘어진 타격음
      const vol = Math.min(1, 0.35 + v / 9), j = 0.9 + Math.random() * 0.2;
      tone({ freq: 150 * j, dur: 0.5, gain: 0.75 * vol, slideTo: 46, send: 0.35 });
      noise({ dur: 0.16, gain: 0.5 * vol, freq: (kind === 'die' ? 1900 : 700) * j, q: 1.4, send: 0.5 });
      tone({ freq: (kind === 'die' ? 880 : 300) * j, type: 'triangle', dur: 0.22, gain: 0.18 * vol, slideTo: (kind === 'die' ? 520 : 170) * j, send: 0.4 });
      return;
    }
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
  /** 던지기 전 손안에서 주사위가 부딪는 달그락 한 번. k 0~1 세기 */
  rattle(k = 0.3) {
    if (!ready()) return;
    const n = 1 + Math.round(2 * k);
    for (let i = 0; i < n; i++) noise({ t: i * 0.022 + Math.random() * 0.01, dur: 0.022, gain: 0.07 + 0.1 * k, freq: 3000 + Math.random() * 2200, q: 4 });
  },
  /** 컵을 판에 엎는 소리: 묵직한 "쿵" + 안에서 주사위가 한 번 부딪는 소리 */
  cupSlam() {
    if (!ready()) return;
    tone({ freq: 120, dur: 0.2, gain: 0.55, slideTo: 52, send: 0.25 });
    noise({ dur: 0.07, gain: 0.4, freq: 520, q: 0.8, send: 0.2 });
    for (let i = 0; i < 3; i++) noise({ t: 0.02 + i * 0.03 + Math.random() * 0.01, dur: 0.025, gain: 0.13, freq: 3200 + Math.random() * 1600, q: 3 });
  },
  /** 컵을 들어 올리는 소리: 가볍게 스치는 바람 */
  cupLift() {
    if (!ready()) return;
    noise({ dur: 0.2, gain: 0.07, freq: 1400, q: 0.5 });
    tone({ freq: 300, type: 'triangle', dur: 0.12, gain: 0.05, slideTo: 520 });
  },
  /** k: 던지는 세기 0(가볍게 굴림) ~ 1(가장 세게). 세면 달그락이 크고 촘촘하며 묵직한 한 번이 깔린다 */
  throwDice(k = 0.4) {
    if (!ready()) return;
    const n = 3 + Math.round(4 * k), g = 0.09 + 0.13 * k;
    for (let i = 0; i < n; i++) noise({ t: i * (0.05 - 0.02 * k), dur: 0.03, gain: g, freq: 3600 + Math.random() * 1500, q: 3 });
    noise({ t: 0.12, dur: 0.22, gain: 0.04 + 0.06 * k, freq: 700, q: 0.5 });
    if (k > 0.5) tone({ freq: 120, dur: 0.14, gain: 0.1 + 0.12 * (k - 0.5), slideTo: 70 });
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
  /** 주사위가 점수를 하나씩 보탤 때: 한 계단씩 올라가는 짧은 음(k번째) + 칸에 닿는 "톡" */
  give(k) {
    if (!ready()) return;
    noise({ dur: 0.02, gain: 0.1, freq: 2600 + k * 260, q: 1.6 });
    mallet({ note: PENTA[3 + Math.min(k, 6)], gain: 0.075, dur: 0.42, bright: 0.7, send: 0.3 });
  },
  /** 같은 눈·이어지는 눈을 알아봤을 때: 주사위가 하나씩 뛰며 내는 맑고 작은 음 */
  match(k) {
    if (!ready()) return;
    mallet({ note: PENTA[6 + Math.min(k, 5)], gain: 0.05, dur: 0.5, bright: 0.9, send: 0.5 });
  },
  /** 다음 목표(바로 위 기록)를 넘었을 때: 가볍게 올라가는 두 음 */
  pass() {
    if (!ready()) return;
    mallet({ note: 79, gain: 0.085, dur: 0.6, send: 0.5 });
    mallet({ note: 86, t: 0.09, gain: 0.08, dur: 1.0, send: 0.6 });
  },
  /** 숫자 올라가는 소리: 연필 끝으로 톡톡 치는 정도로 아주 작게 */
  tick() { if (ready()) noise({ dur: 0.014, gain: 0.2, freq: 3200, q: 1.2 }); },

  // ---------- 야추 연출 ----------
  /** 슬로 모션에 들어가고 나올 때(부딪히는 소리가 달라진다) */
  setSlow(on) { slowMo = on; },
  /**
   * 긴장 구간(같은 눈 4개를 남기고 마지막 하나를 굴릴 때): 배경음악이 잦아들고, 바람이 차오르고, 심장이 점점 빨리 뛴다.
   * on=false로 끈다. keepQuiet: 끈 뒤에도 배경음악을 줄여 둔다(곧바로 야추 연출이 이어질 때).
   */
  tension(on, keepQuiet = false) {
    if (tense) {
      clearTimeout(tense.beat);
      const now = ctx.currentTime;
      tense.g.gain.cancelScheduledValues(now); tense.g.gain.setTargetAtTime(0.0001, now, 0.05);
      const dead = tense; setTimeout(() => { try { dead.src.stop(); dead.drone.stop(); } catch { /* 이미 멈춤 */ } }, 400);
      tense = null;
      if (!keepQuiet) { musicBus.gain.cancelScheduledValues(now); musicBus.gain.setTargetAtTime(MUSIC_GAIN, now + 0.25, 0.5); }
    }
    if (!on || !ready()) return;
    const now = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(now); musicBus.gain.setTargetAtTime(MUSIC_GAIN * 0.12, now, 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.5, now + 3.5);
    g.connect(sfxBus); const sg = ctx.createGain(); sg.gain.value = 0.4; g.connect(sg).connect(reverb);
    // 차오르는 바람: 걸러 낸 잡음이 점점 밝아진다
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(260, now); f.frequency.exponentialRampToValueAtTime(3200, now + 4.5);
    const ng = ctx.createGain(); ng.gain.value = 0.16; src.connect(f).connect(ng).connect(g); src.start(now);
    // 낮게 깔리며 서서히 올라가는 음
    const drone = ctx.createOscillator(); drone.type = 'triangle';
    drone.frequency.setValueAtTime(58, now); drone.frequency.exponentialRampToValueAtTime(116, now + 4.5);
    const dg = ctx.createGain(); dg.gain.value = 0.32; drone.connect(dg).connect(g); drone.start(now);
    tense = { g, src, drone, beat: 0 };
    // 심장 박동: 쿵-쿵, 갈수록 빨라진다
    let gap = 620;
    const beat = () => {
      if (!tense || !ready()) return;
      tone({ freq: 74, dur: 0.16, gain: 0.7, slideTo: 40 });
      tone({ t: 0.15, freq: 66, dur: 0.14, gain: 0.45, slideTo: 38 });
      gap = Math.max(330, gap * 0.9);
      tense.beat = setTimeout(beat, gap);
    };
    beat();
  },
  /** 아깝게 빗나갔을 때: 조용히 가라앉는 두 음(놀리는 소리가 아니라 숨을 내쉬는 느낌) */
  miss() {
    if (!ready()) return;
    mallet({ note: 67, gain: 0.07, dur: 0.9, bright: 0.4, warm: true });
    mallet({ note: 62, t: 0.16, gain: 0.07, dur: 1.4, bright: 0.3, warm: true, send: 0.6 });
  },
  /** 야추 확정 "딱!": 배경음악을 뚝 끊고, 나무를 치는 날카로운 한 번 + 낮은 울림 */
  yachtSnap() {
    if (!ready()) return;
    const now = ctx.currentTime;
    music.hold = true; // 축하 음악이 끝날 때까지 평소 배경음악은 쉰다
    clearTimeout(partyTimer);
    partyTimer = setTimeout(() => music.resume(), 9000); // 연출이 중간에 끊겨도 음악이 꺼진 채로 남지 않게
    musicBus.gain.cancelScheduledValues(now); musicBus.gain.setTargetAtTime(0.0001, now, 0.015);
    noise({ dur: 0.05, gain: 0.6, freq: 2600, q: 4, send: 0.5 });
    tone({ freq: 1750, type: 'triangle', dur: 0.05, gain: 0.34, send: 0.4 });
    tone({ freq: 130, dur: 0.6, gain: 0.58, slideTo: 42, send: 0.3 });
  },
  /** 주사위가 하나씩 튀어 오를 때(k = 0~4): 음이 계단처럼 올라가고 갈수록 커진다 */
  yachtHop(k) {
    if (!ready()) return;
    const note = [72, 76, 79, 84, 88][k] ?? 88, up = 1 + k * 0.22;
    mallet({ note, gain: 0.1 * up, dur: 1.0, warm: true, send: 0.6, bus: sfxBus });
    mallet({ note: note + 12, t: 0.02, gain: 0.035 * up, dur: 0.6, send: 0.7, bus: sfxBus });
    tone({ freq: 190, dur: 0.14, gain: 0.3 * up, slideTo: 70 });                              // 발 구르는 낮은 소리
    noise({ dur: 0.12, gain: 0.07 * up, freq: 5200 + k * 700, q: 0.7, type: 'highpass' });    // 휙
  },
  /** 다 같이 뛰어오르기 직전: 숨을 들이쉬듯 차오르는 소리 */
  yachtWind() {
    if (!ready()) return;
    swell({ rise: 0.62, fall: 0.12, gain: 0.2, freq: 3800 });
    tone({ freq: 220, type: 'triangle', dur: 0.66, gain: 0.16, slideTo: 880, attack: 0.3, send: 0.4 });
  },
  /** 내려찍는 순간: 쾅 + 심벌 + 크게 울리는 화음 + 반짝임, 그리고 축하 음악으로 넘어간다 */
  yachtSlam() {
    if (!ready()) return;
    tone({ freq: 150, dur: 1.1, gain: 0.54, slideTo: 34, send: 0.3 });                           // 쾅
    noise({ dur: 0.09, gain: 0.45, freq: 1400, q: 0.8, send: 0.4 });
    noise({ dur: 2.0, gain: 0.22, freq: 5200, q: 0.5, type: 'highpass', send: 0.6 });          // 심벌
    bass(36, { dur: 2.6, gain: 0.22 });
    strum([48, 55, 60, 64, 67, 72, 74, 76, 79, 84], { gap: 0.016, gain: 0.11, dur: 3.2, warm: true, send: 0.6 });
    for (let i = 0; i < 14; i++) {
      mallet({ note: PENTA[8 + Math.floor(Math.random() * 8)] + 12 * (i % 2), t: 0.25 + i * 0.085 + Math.random() * 0.04, gain: 0.03, dur: 0.9, bright: 0.6, send: 0.9 });
    }
    music.party(0.62);
  },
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
  wanted: false, timer: null, nextBar: 0, bar: 0, hold: false,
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
    if (!ctx || ctx.state !== 'running' || this.hold) return;
    while (this.nextBar < ctx.currentTime + 0.5) {
      this.playBar(BARS[this.bar % BARS.length], this.nextBar - ctx.currentTime, this.bar);
      this.nextBar += BEAT * 4;
      this.bar++;
    }
  },
  /**
   * 야추 축하 음악: 빠르고 밝은 네 마디(도-라단-파-솔) + 마침. 평소 음악은 그동안 쉬었다가 끝나면 돌아온다.
   * 모두 미리 예약해 두므로 화면이 버벅여도 박자가 밀리지 않는다.
   */
  party(t0 = 0) {
    if (!ready()) return;
    const B = 60 / 128, bus = partyBus;
    const CH = [
      { ch: [60, 64, 67, 69, 74], root: 36, riff: [72, 76, 79, 81, 84] },   // C6/9
      { ch: [57, 60, 64, 67, 72], root: 33, riff: [81, 79, 76, 79, 81] },   // Am7
      { ch: [53, 57, 60, 64, 69], root: 29, riff: [77, 81, 84, 86, 84] },   // Fmaj7
      { ch: [55, 59, 62, 65, 69], root: 31, riff: [79, 83, 86, 88, 91] },   // G9
    ];
    CH.forEach((c, bar) => {
      const t = t0 + bar * B * 4;
      for (let i = 0; i < 4; i++) {
        tone({ t: t + i * B, freq: 125, dur: 0.2, gain: 0.6, slideTo: 44, bus });                                    // 킥
        noise({ t: t + (i + 0.5) * B, dur: 0.04, gain: 0.09, freq: 8500, q: 0.6, type: 'highpass', bus });             // 엇박 하이햇
        if (i % 2 === 1) for (const d of [0, 0.011, 0.024]) noise({ t: t + i * B + d, dur: 0.1, gain: 0.2, freq: 1500, q: 0.9, bus, send: 0.35 }); // 손뼉
        for (const h of [0, 0.5]) { // 통통 튀는 베이스(옥타브 오르내림)
          const n = c.root + (h ? 12 : 0) + 12;
          tone({ t: t + (i + h) * B, freq: midi(n), type: 'triangle', dur: B * 0.42, gain: 0.3, attack: 0.008, bus });
        }
      }
      for (const at of [0, 0.75, 1.5, 2.5, 3.25]) c.ch.forEach((n, i) => { // 당김음 화음
        tone({ t: t + at * B + i * 0.006, freq: midi(n), dur: 0.26, gain: 0.07, attack: 0.006, bus, send: 0.3 });
        tone({ t: t + at * B + i * 0.006, freq: midi(n) * 2, type: 'triangle', dur: 0.14, gain: 0.02, bus });
      });
      c.riff.forEach((n, i) => mallet({ note: n, t: t + (1.5 + i * 0.5) * B, gain: 0.085, dur: 0.5, bright: 1, send: 0.5, bus })); // 올라가는 가락
    });
    // 마침: 다섯째 마디 첫 박에 크게
    const end = t0 + 16 * B;
    tone({ t: end, freq: 125, dur: 0.5, gain: 0.7, slideTo: 40, bus });
    noise({ t: end, dur: 1.4, gain: 0.16, freq: 5600, q: 0.5, type: 'highpass', bus, send: 0.6 });
    [48, 60, 64, 67, 72, 76, 79, 84].forEach((n, i) => mallet({ note: n, t: end + i * 0.014, gain: 0.1, dur: 2.4, warm: true, send: 0.6, bus }));
    // 끝나면 평소 배경음악이 서서히 돌아온다
    clearTimeout(partyTimer);
    partyTimer = setTimeout(() => this.resume(), (end + 0.9) * 1000);
  },
  /** 야추 연출로 쉬던 평소 배경음악을 다시 튼다 */
  resume() {
    clearTimeout(partyTimer);
    this.hold = false;
    if (!ctx) return;
    const now = ctx.currentTime;
    this.nextBar = Math.max(this.nextBar, now + 0.15);
    musicBus.gain.cancelScheduledValues(now); musicBus.gain.setValueAtTime(0.0001, now); musicBus.gain.setTargetAtTime(MUSIC_GAIN, now + 0.1, 0.7);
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
