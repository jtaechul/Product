// 야추 — 화면과 진행. 규칙 계산은 scoring.js, 주사위 판은 stage3d.js(예비 stage2d.js),
// 소리는 audio.js, 화면 효과는 fx.js가 맡는다.
import { CATEGORIES, previewScores, totals, scoreFor, BONUS_AT, BONUS } from './scoring.js?v=21';
import { sfx, music, unlock, isEnabled, setEnabled } from './audio.js?v=41';
import * as fx from './fx.js?v=21';
import { woodCanvas } from './textures.js?v=21';

// ---------- 설정 ----------
const TURNS = CATEGORIES.length;      // 12
const ROLLS_PER_TURN = 3;
const SHAKE_THRESHOLD = 15;           // m/s² 가속도 변화
const SHAKE_COOLDOWN = 700;
const API = new URLSearchParams(location.search).get('api') || 'https://speed-yacht.jtaechul.workers.dev';
// 행사 전용 주소(…/speed-yacht/event/): 상품 공지가 뜨고 하루 3판만 기록된다. 순위표·내 최고 점수는 기본 주소와 따로 쓴다.
// 기본 주소는 횟수 제한·마감 없이 모든 판이 기록된다(연습 판 없음)
const EVENT = /\/event\/?$/.test(location.pathname) || new URLSearchParams(location.search).has('event');
// 몰입 연출 1단계(다음 목표 표시 · 조합 알아보기 · 점수 쌓이는 손맛). 점수와 기록에는 영향이 없는 연출만 있다.
// 상품이 걸린 행사 주소는 진행 중이라, 기본 주소에서 먼저 써 보고 확인한 뒤에 켠다. (?extra=1 / ?extra=0 으로 바꿔 볼 수 있다)
const QUERY = new URLSearchParams(location.search);
const EXTRA = QUERY.has('extra') ? QUERY.get('extra') !== '0' : !EVENT;
// 컵 연출(일반 주소 기본). 1: 짧게=컵을 엎었다 들기·길게=흔들다 쏟기 / ?cup=2: 항상 흔들다 쏟기 / ?cup=0: 끔(예전처럼 던지기)
const CUP = !(EXTRA || EVENT) || QUERY.get('cup') === '0' ? '' : QUERY.get('cup') === '2' ? '2' : '1'; // 컵 연출: 일반·행사 주소 모두
const FEEL = EXTRA || !!CUP; // 누르는 길이·흔드는 길이로 던지는 모양이 갈린다(컵 연출에 필요). 그 밖의 연출(EXTRA)은 일반 주소에서만
// best·game·pending 뒤의 숫자는 기록을 비울 때 함께 올린다(각 폰에 남은 옛 최고 점수·하던 판을 버림)
const LSP = EVENT ? 'sye.' : 'sy.'; // 이름·게임 방법 확인은 두 주소가 함께 쓰고, 기록은 따로
const LS = { name: 'sy.name', best: LSP + 'best4', game: LSP + 'game4', pending: LSP + 'pending4', help: 'sy.help3', notice: LSP + 'noticeHide', lead: LSP + 'lead' };
for (const k of ['sy.best3', 'sy.game3', 'sy.pending3']) { try { localStorage.removeItem(k); } catch { /* 저장소를 못 쓰는 환경 */ } }
const COMBOS = ['yacht', 'largeStraight', 'fourKind', 'fullHouse', 'smallStraight'];
const CAT = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));

const $ = id => document.getElementById(id);
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const rand6 = () => 1 + Math.floor(Math.random() * 6);
const wait = ms => new Promise(r => setTimeout(r, ms));
const buzz = p => { try { navigator.vibrate?.(p); } catch { /* 지원 안 하는 기기 */ } };

// ---------- 서버 ----------
// 기록 판은 휴대폰에서 손으로 할 때만 받는다. 서버가 판단할 수 있게 기기 정보와 누른 횟수를 함께 보낸다.
const inp = { t: 0, m: 0 };
document.addEventListener('pointerdown', e => { if (e.isTrusted) inp[e.pointerType === 'mouse' ? 'm' : 't']++; }, true);
const envSig = () => ({
  wd: navigator.webdriver ? 1 : 0, pf: String(navigator.platform || ''), tp: navigator.maxTouchPoints || 0,
  co: matchMedia('(pointer: coarse)').matches ? 1 : 0, t: inp.t, m: inp.m,
});

// 이 기기(브라우저)를 가리키는 무작위 값. 행사 순위표는 이름을 처음 쓴 기기만 그 이름으로 기록 판을 받는다
function devId() {
  try {
    let d = localStorage.getItem('sy.dev');
    if (!/^[0-9a-f]{32}$/.test(d || '')) { d = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('sy.dev', d); }
    return d;
  } catch { return ''; }
}
/** 이름에는 글자·숫자·빈칸·_-. 만 쓴다(서버와 같은 규칙) */
const tidyName = s => String(s ?? '').slice(0, 200).normalize('NFKC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().normalize('NFC').slice(0, 10).trim();
const CLIENT_V = 27; // 서버 주사위를 쓰는 화면 판 번호(서버의 CLIENT_MIN 과 맞춘다)
async function api(path, body, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(API + path + (EVENT ? (path.includes('?') ? '&' : '?') + 'board=event' : ''), body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, env: envSig(), v: CLIENT_V, dev: devId() }), signal: ctrl.signal }
      : { signal: ctrl.signal });
    const r = await res.json();
    // 운영자가 이름을 바꿨다: 이 폰에 저장된 이름도 새 이름으로 고친다(지금 쓰는 이름으로 물었을 때만)
    const asked = body ? body.name : new URLSearchParams(path.split('?')[1] || '').get('name');
    if (r && typeof r.renamed === 'string' && asked === getName()) adoptName(r.renamed);
    return r;
  } finally { clearTimeout(timer); }
}
function adoptName(to) {
  const old = getName();
  to = String(to).trim().slice(0, 10);
  if (!to || to === old) return;
  localStorage.setItem(LS.name, to);
  for (const k of ['sy.game4', 'sy.pending4', 'sye.game4', 'sye.pending4']) { // 하던 판·못 올린 기록에 적힌 이름도 함께 고친다(두 주소 모두)
    const o = readJSON(k);
    if (o && o.name === old) { o.name = to; localStorage.setItem(k, JSON.stringify(o)); }
  }
  $('homeName').textContent = to;
  toast(`운영자가 이름을 ‘${to}’(으)로 바꿨습니다.`);
}
function toast(text, ms = 5000) {
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
}

// ---------- 공용 ----------
const getName = () => localStorage.getItem(LS.name) || '';
const getBest = () => Number(localStorage.getItem(LS.best) || 0);
const readJSON = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

/** 코드로 그리는 작은 주사위 (점수표·도움말·시작 화면용) */
function dieEl(v, cls = 'mini') {
  const d = document.createElement('span');
  d.className = `${cls}${v === 1 ? ' one' : ''}`;
  for (let i = 0; i < 9; i++) {
    const p = document.createElement('i');
    if (PIPS[v].includes(i)) p.className = 'on';
    d.appendChild(p);
  }
  return d;
}
const nameOf = c => (c.face ? `${c.face}` : c.label);

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  if (id === 'home') fitHome();
}

// ---------- 흔들기 ----------
// 권한 응답만 믿지 않고, 실제 센서 값이 한 번이라도 들어오면(live) 흔들기 사용 가능으로 본다.
const motion = {
  state: 'unknown', live: false, listening: false,
  last: null, lastShake: 0, onShake: null, onLive: null, armed: true,
  async request() {
    if (this.state !== 'unknown') return this.state;
    if (typeof DeviceMotionEvent === 'undefined' || !window.isSecureContext) return (this.state = 'unsupported');
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      // iOS: 반드시 탭 직후 호출해야 권한 창이 뜬다
      try { this.state = (await DeviceMotionEvent.requestPermission()) === 'granted' ? 'granted' : 'denied'; }
      catch { this.state = 'denied'; }
    } else {
      this.state = 'granted';
    }
    if (!this.listening) {
      this.listening = true;
      window.addEventListener('devicemotion', e => this.handle(e));
    }
    return this.state;
  },
  handle(e) {
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    if (!this.live) { this.live = true; this.onLive?.(); }
    const cur = { x: a.x, y: a.y, z: a.z };
    if (this.last) {
      const delta = Math.hypot(cur.x - this.last.x, cur.y - this.last.y, cur.z - this.last.z);
      const now = performance.now();
      if (this.sustain) {
        // 중력(천천히 변하는 성분)을 빼고 흔든 가속도만 남긴다. 그 크기가 한동안(0.28초) 잠잠하면 '흔들기를 멈춘 것'으로 본다
        // (한 방향으로 흔들면 오갈 때마다 크기가 0을 지나므로, 순간값이 아니라 잠잠한 시간으로 판단한다)
        const gap = now - (this.lastT || now), dtm = Math.min(120, gap), el = Math.min(100, gap), s = 1 - Math.exp(-dtm / 400), gr = this.grav;
        gr.x += (cur.x - gr.x) * s; gr.y += (cur.y - gr.y) * s; gr.z += (cur.z - gr.z) * s;
        const lx = cur.x - gr.x, ly = cur.y - gr.y, lz = cur.z - gr.z, mag = Math.hypot(lx, ly, lz);
        // 한 번 굴린 뒤에는 폰이 0.35초쯤 가만히 있어야(굴림이 끝난 뒤 기준) 다음 흔들기를 받는다 — 굴린 직후 손이 움직여 또 던져지는 일을 막는다
        if (!this.armed) {
          this.calm = mag < 4.5 && !this.active && (!this.idle || this.idle()) ? (this.calm || 0) + el : 0;
          if (this.calm >= 350) this.armed = true;
        }
        if (!this.active && this.armed && (delta > SHAKE_THRESHOLD || mag > 8.5) && this.onShakeStart?.()) { this.active = true; this.level = mag; this.quiet = 0; this.span = 0; }
        if (this.active) {
          this.quiet = mag > 4.5 ? 0 : this.quiet + el;
          this.span += el;
          this.level = Math.max(mag, this.level * Math.pow(0.5, dtm / 1200)); // 요즘 가장 세게 흔든 정도(천천히 잊는다)
          const k = Math.max(0, Math.min(1, (this.level - 6) / 14));
          this.k = k;
          if (this.quiet > 300 || this.span > 6000) this.finish(); // 손을 멈추면 굴린다
          else this.onShakeMove?.(k, lx, ly, lz);
        }
      } else if (delta > SHAKE_THRESHOLD && now - this.lastShake > SHAKE_COOLDOWN) {
        this.lastShake = now;
        this.onShake?.(Math.min(1.25, 0.9 + delta / 80));
      }
    }
    if (!this.grav) this.grav = { ...cur };
    this.last = cur; this.lastT = performance.now();
  },
  /** 흔들기를 끝내고 굴린다 */
  finish() {
    if (!this.active) return;
    this.active = false; this.armed = false; this.calm = 0; this.lastShake = performance.now();
    this.onShakeEnd?.(this.k || 0, this.span - this.quiet < 250);
  },
  /** 흔들기를 없던 일로 한다(굴리지 않는다): 화면이 가려졌을 때 */
  abort() {
    if (!this.active) return;
    this.active = false; this.armed = false; this.calm = 0;
    this.onShakeAbort?.();
  },
  /** 흔드는 도중 센서 값이 끊기면(0.45초 넘게 안 들어오면) 멈춘 것으로 보고 굴린다 — 값이 다시 올 때까지 컵이 끝없이 흔들리지 않게 */
  watch() {
    // 두 번 잇달아 끊겨 있을 때만 끝낸다(화면이 잠깐 버벅여 밀린 것과 구분)
    this.stale = this.active && performance.now() - (this.lastT || 0) > 450 ? (this.stale || 0) + 1 : 0;
    if (this.stale >= 2) { this.stale = 0; this.finish(); }
  },
};
setInterval(() => motion.watch(), 150);

// ---------- 화면 크기·확대 막기 ----------
// 폰을 가로로 돌리면 안내만 띄우고 판은 건드리지 않는다(세로 전용).
const landscapeBlocked = matchMedia('(orientation: landscape) and (max-height: 520px)');
/**
 * 앱 높이를 실제 보이는 높이에 맞추고 판·점수표 자리를 다시 잡는다.
 * 폰 브라우저(특히 앱 안 브라우저)는 화면을 돌린 직후 높이를 늦게 알려 주는 일이 있어, 조금씩 간격을 두고 몇 번 더 맞춘다.
 */
/** 첫 화면이 한 화면에 다 들어오도록, 넘치면 꾸밈부터 단계별로 줄인다(끌어내릴 필요 없게) */
const HOME_FITS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
function fitHome() {
  const home = $('home'), body = home.querySelector('.home-body');
  if (!home.classList.contains('active')) return;
  home.classList.remove(...HOME_FITS);
  for (const f of HOME_FITS) {
    if (body.scrollHeight <= body.clientHeight + 1) break;
    home.classList.add(f);
  }
  body.scrollTop = 0;
}

function fitApp() {
  document.documentElement.style.setProperty('--app-h', `${window.innerHeight}px`);
  if (window.scrollY || window.scrollX) window.scrollTo(0, 0); // 돌린 뒤 화면이 밀려 있는 경우
  if (landscapeBlocked.matches) return;
  fitHome();
  stage?.resize();
  if (g.sheet) layoutSheet();
}
let fitTimers = [];
function scheduleFit() {
  fitTimers.forEach(clearTimeout);
  fitApp();
  fitTimers = [120, 400, 900, 1600].map(ms => setTimeout(fitApp, ms));
}
function guardViewport() {
  addEventListener('resize', scheduleFit);
  addEventListener('orientationchange', scheduleFit);
  addEventListener('pageshow', scheduleFit);
  window.visualViewport?.addEventListener('resize', scheduleFit);
  landscapeBlocked.addEventListener?.('change', scheduleFit);
  scheduleFit();
  // 두 번 두드려 확대 / 두 손가락 확대 막기 (CSS touch-action을 무시하는 브라우저 대비)
  let last = { t: 0, x: 0, y: 0 };
  document.addEventListener('touchend', e => {
    const c = e.changedTouches[0], now = performance.now();
    const twice = now - last.t < 350 && Math.hypot(c.clientX - last.x, c.clientY - last.y) < 40;
    last = { t: now, x: c.clientX, y: c.clientY };
    if (!twice || e.target.closest?.('input, textarea')) return;
    e.preventDefault();                     // 브라우저의 "두 번 두드려 확대"를 막고
    e.target.closest?.('button')?.click();  // 버튼 눌림은 직접 전달한다
  }, { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
}

// ---------- 주사위 판 ----------
let stage = null;
async function ensureStage() {
  if (stage) return stage;
  const el = $('stage');
  const opts = {
    onImpact: (v, kind) => { sfx.impact(v, kind); if (kind === 'floor' && v > 9) buzz(6); },
    runway: () => $('play').getBoundingClientRect().bottom - el.getBoundingClientRect().bottom,
    frozen: () => landscapeBlocked.matches,
    onSlow: on => sfx.setSlow(on),
    onCup: (ev, k) => {
      if (ev === 'rattle') sfx.rattle(k);
      else if (ev === 'slam') { sfx.cupSlam(); buzz(22); }
      else if (ev === 'lift') sfx.cupLift();
      else if (ev === 'lost') { rattle.on = false; $('btnMain').classList.remove('rattling'); if (g.active && g.dice && !g.rolling) showGroup({ quiet: true }); } else if (ev === 'pour') { sfx.throwDice(k); buzz(10 + Math.round(30 * k)); }
    },
  };
  try {
    if (new URLSearchParams(location.search).has('2d')) throw new Error('2D 지정');
    const { Stage3D } = await import('./stage3d.js?v=41');
    stage = new Stage3D(el, opts);
  } catch (e) {
    console.warn('3D 주사위 판을 쓸 수 없어 2D로 바꿉니다:', e?.message || e);
    const { Stage2D } = await import('./stage2d.js?v=41');
    stage = new Stage2D(el, opts);
  }
  stage.onTap = toggleKeep;
  return stage;
}

// ---------- 게임 상태 ----------
const blankKept = () => [false, false, false, false, false];
const g = {
  active: false, card: {}, moves: [], dice: null, kept: blankKept(), rollsLeft: ROLLS_PER_TURN,
  rolling: false, busy: false, selected: null, lastCombo: null, sheet: false,
  ticket: null, ranked: false, ticketPromise: null, shownTotal: 0, groupKey: '',
};

function save() {
  if (!g.active) return localStorage.removeItem(LS.game);
  localStorage.setItem(LS.game, JSON.stringify({
    v: 3, name: getName(), card: g.card, moves: g.moves, dice: g.dice, kept: g.kept,
    rollsLeft: g.rollsLeft, rolling: g.rolling, ticket: g.ticket, ranked: g.ranked,
  }));
}
function loadSaved() {
  const s = readJSON(LS.game);
  return s && s.v === 3 && s.name === getName() && Object.keys(s.card || {}).length < TURNS ? s : null;
}

const cellEls = {};
function buildUI() {
  const grid = $('grid');
  for (const c of CATEGORIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = c.face ? 'cell num' : 'cell combo';
    b.dataset.key = c.key;
    const text = document.createElement('span');
    text.className = 'cell-text';
    if (c.face) text.appendChild(dieEl(c.face));
    else text.appendChild(Object.assign(document.createElement('span'), { className: 'cell-name', textContent: c.label }));
    text.appendChild(Object.assign(document.createElement('span'), { className: 'cell-hint', textContent: c.hint }));
    b.append(text, Object.assign(document.createElement('b'), { className: 'cell-score' }));
    b.addEventListener('click', () => select(c.key));
    cellEls[c.key] = b;
    grid.appendChild(b);
  }
  // 시작 화면 장식 주사위
  const hero = document.querySelector('.home-dice');
  [5, 1, 6, 3, 4].forEach(v => hero.appendChild(dieEl(v, 'big-die')));
  // 도움말 점수표
  const table = $('helpTable');
  const row = (name, desc, example, points) => {
    const r = document.createElement('div');
    r.className = 'ht-row';
    const ex = document.createElement('div');
    ex.className = 'ht-ex';
    example.forEach(v => ex.appendChild(dieEl(v)));
    ex.appendChild(Object.assign(document.createElement('b'), { textContent: typeof points === 'number' ? `${points}점` : points }));
    r.append(
      Object.assign(document.createElement('div'), { className: 'ht-name', textContent: name }),
      Object.assign(document.createElement('div'), { className: 'ht-desc', textContent: desc }), ex);
    table.appendChild(r);
  };
  row('1부터 6까지', `그 눈만 골라서 더합니다. 예: 3 칸에는 3만`, CAT.threes.example, CAT.threes.exampleScore);
  row('보너스', `1부터 6까지 여섯 칸의 합이 ${BONUS_AT}점 이상이면 ${BONUS}점을 더 받습니다. 칸마다 그 눈을 3개씩 모으면 딱 ${BONUS_AT}점입니다.`, [], `+${BONUS}점`);
  for (const c of CATEGORIES) if (!c.face) row(c.label, `${c.need} → ${c.hint}`, c.example, c.exampleScore);
  // 나무 테이블 배경
  try {
    const wood = woodCanvas(640, 1280, { planks: 4, seed: 21, base: '#5E3B22', dark: '#2A170C', light: '#86593A' });
    document.documentElement.style.setProperty('--wood', `url(${wood.toDataURL('image/jpeg', 0.82)})`);
  } catch { /* 배경색만으로도 충분 */ }
}

// ---------- 그리기 ----------
/** 점수표 종이를 놓을 자리: 주사위 판 아래쪽을 덮되, 위쪽 띠(한 줄로 선 주사위)는 가리지 않는다 */
function layoutSheet() {
  const play = $('play').getBoundingClientRect(), st = $('stage').getBoundingClientRect();
  const keep = Math.min(stage ? stage.keepBottomPx() : st.height * 0.3, st.height * 0.45);
  const top = Math.max(st.top - play.top + keep + 6, st.bottom - play.top - (6 * 60 + 12 + 34)); // 한 칸이 60px를 넘지 않게(+보너스 줄)
  $('sheetWrap').style.top = `${top}px`;
  $('sheetWrap').style.bottom = `${play.bottom - st.bottom}px`;
}
function setSheet(open, quiet = false) {
  if (g.sheet === open && $('play').classList.contains('sheet-open') === open) return;
  g.sheet = open;
  if (open) layoutSheet();
  $('play').classList.toggle('sheet-open', open);
  stage?.lineUp(open);
  if (!quiet) sfx.paper(open);
}

/** 점수표 아래 보너스 줄: 1~6 칸 합이 63 이상이면 +35 */
function renderBonus() {
  const t = totals(g.card);
  const upperLeft = CATEGORIES.filter(c => c.face && !(c.key in g.card));
  const reachable = t.upper + upperLeft.reduce((a, c) => a + c.face * 5, 0) >= BONUS_AT;
  $('upperSum').textContent = t.upper;
  $('bonusFill').style.width = `${Math.min(100, t.upper / BONUS_AT * 100)}%`;
  const bar = $('bonusBar');
  bar.classList.toggle('got', t.bonus > 0);
  bar.classList.toggle('lost', !t.bonus && !reachable);
  $('bonusNote').textContent = t.bonus ? `보너스 +${BONUS}점 받음` : reachable ? `${BONUS_AT}점 이상이면 +${BONUS}점` : '보너스는 놓쳤습니다';
}

function render() {
  const preview = g.dice && !g.rolling ? previewScores(g.dice, g.card) : null;
  const maxV = preview ? Math.max(0, ...Object.values(preview)) : 0;
  for (const c of CATEGORIES) {
    const el = cellEls[c.key];
    const sc = el.querySelector('.cell-score');
    const used = c.key in g.card;
    el.classList.toggle('used', used);
    el.classList.toggle('selected', g.selected === c.key);
    el.classList.remove('best', 'zero', 'open');
    if (used) { sc.textContent = g.card[c.key]; el.disabled = true; continue; }
    el.disabled = false;
    if (preview) {
      const v = preview[c.key];
      sc.textContent = v;
      el.classList.add('open');
      if (v === 0) el.classList.add('zero');
      else if (v === maxV) el.classList.add('best');
    } else sc.textContent = '';
  }
  const filled = Object.keys(g.card).length;
  $('turnNo').textContent = Math.min(TURNS, filled + 1);
  renderBonus();

  const s = g.rolling || !g.dice ? 1 : g.sheet ? 3 : 2;
  document.querySelectorAll('.steps li').forEach(li => {
    const n = Number(li.dataset.step);
    li.classList.toggle('now', n === s);
    li.classList.toggle('done', n < s);
  });

  const main = $('btnMain'), side = $('btnSide'), pips = $('rollPips');
  const keptN = g.kept.filter(Boolean).length;
  // 점수표를 열지 않아도 판단할 수 있게, 지금 가장 높은 칸을 알려 준다
  const bestKey = preview && maxV > 0 ? CATEGORIES.find(c => preview[c.key] === maxV).key : null;
  const tip = !preview ? '' : bestKey ? ` 지금 적는다면 '${nameOf(CAT[bestKey])}' 칸 ${maxV}점이 가장 높습니다.` : ' 지금은 점수가 나는 칸이 없습니다.';
  let hint = '', text = '', disabled = false, confirm = false, showPips = true, sideText = '', sideStrong = false;
  if (g.rolling) {
    text = '굴러갑니다'; hint = '주사위가 멈출 때까지 기다리세요.'; disabled = true;
  } else if (g.auto && g.selected) {
    const pts = preview[g.selected], nm = nameOf(CAT[g.selected]);
    showPips = false; disabled = true;
    text = `${pts}점 적기`;
    hint = `마지막 칸입니다. '${nm}' 칸에 ${pts}점을 자동으로 적습니다.`;
  } else if (g.busy) {
    text = '굴리기'; disabled = true;
  } else if (g.sheet) {
    showPips = false;
    sideText = g.rollsLeft > 0 ? '주사위로' : '';
    if (g.selected) {
      const pts = preview[g.selected], nm = nameOf(CAT[g.selected]);
      confirm = true;
      text = `${pts}점 적기`;
      hint = lastOpen() && g.rollsLeft > 0 ? `마지막 칸입니다. 지금 적으려면 아래 버튼을, 더 굴리려면 ‘주사위로’를 누르세요.`
        : pts > 0 ? `'${nm}' 칸에 ${pts}점을 적습니다. 한 번 적으면 바꿀 수 없습니다.`
        : `'${nm}' 칸에 0점을 적고 이 칸을 버립니다. 괜찮으면 아래 버튼을 누르세요.`;
    } else {
      text = '칸을 고르세요'; disabled = true;
      hint = g.rollsLeft > 0 ? '점수를 적을 칸을 누르세요. 더 굴리려면 ‘주사위로’를 누르세요.' : '세 번 다 굴렸습니다. 점수를 적을 칸을 누르세요. 노란색이 가장 높은 점수입니다.';
    }
  } else if (!g.dice) {
    text = '굴리기';
    hint = motion.live ? (CUP === '1' ? '톡 누르면 컵을 엎었다 들고, 꾹 누르거나 오래 흔들면 컵을 흔들다 쏟습니다.' : CUP === '2' ? '누르거나 흔들면 컵을 흔들다 쏟습니다. 오래 흔들거나 꾹 누를수록 세게 쏟습니다.' : EXTRA ? '폰을 흔들거나 버튼을 누르세요. 오래 흔들거나 꾹 누를수록 세게 던집니다.' : '폰을 흔들거나 버튼을 눌러 주사위를 굴리세요.') : filled ? '다음 차례입니다. 주사위를 굴리세요.' : '버튼을 눌러 주사위를 굴리세요.';
  } else if (g.rollsLeft === 0) {
    text = '다 굴렸습니다'; disabled = true; showPips = false; sideText = '점수 적기'; sideStrong = true;
    hint = '세 번 다 굴렸습니다. 점수표가 올라옵니다.';
  } else if (keptN === 5) {
    text = '모두 남김'; disabled = true; showPips = false; sideText = '점수 적기'; sideStrong = true;
    hint = '다섯 개를 모두 남겼습니다. ‘점수 적기’를 누르거나, 주사위를 눌러 다시 내려놓으세요.';
  } else {
    sideText = '점수 적기';
    text = keptN ? `${5 - keptN}개 다시 굴리기` : '다시 굴리기';
    const only = lastOpen();
    hint = (keptN ? `남긴 ${keptN}개는 두고 ${5 - keptN}개만 다시 굴립니다.` : '남길 주사위를 누르세요.')
      + (only ? ` 마지막 칸이라 다 굴리면 '${nameOf(CAT[only])}' 칸에 자동으로 적습니다.` : tip);
  }
  $('mainLabel').textContent = text;
  main.disabled = disabled;
  main.classList.toggle('confirm', confirm);
  pips.hidden = !showPips;
  [...pips.children].forEach((p, i) => p.classList.toggle('on', i < g.rollsLeft));
  pips.setAttribute('aria-label', `${g.rollsLeft}번 남음`);
  side.hidden = !sideText;
  if (sideText) side.textContent = sideText;
  side.classList.toggle('strong', sideStrong);
  if (hint !== $('hint').textContent) $('hint').textContent = hint;
}

const FRESH_MS = 62 * 1000;
const BLOCK_MSGS = {
  name_taken: '이 이름은 다른 기기에서 이미 쓰고 있어 이 기기에서는 순위표에 오르지 않습니다. 본인 이름이 맞다면 운영자에게 알려 주세요.',
  rate: '짧은 시간에 판을 너무 많이 시작해 잠시 순위표 기록이 쉬어 갑니다. 한 시간쯤 뒤에 다시 해 주세요.',
  old_page: '게임 화면이 예전 것입니다. 새로 고침한 뒤 다시 시작해 주세요.',
};
const BLOCK_TAGS = { name_taken: '이름 사용 중', rate: '기록 쉬는 중', old_page: '새로 고침 필요' };
const blockMsg = () => BLOCK_MSGS[g.blockWhy] || '순위표 기록은 휴대폰에서 직접 한 판만 올라갑니다. 휴대폰 브라우저로 접속해 주세요.';
const HELD_MSG = '이 이름은 운영자 확인이 끝날 때까지 순위표 기록이 멈춰 있습니다. 운영자에게 문의해 주세요.';

function setModeTag() {
  const tag = $('modeTag');
  tag.textContent = g.ranked ? '기록 판' : g.held ? '기록 멈춤' : g.blocked ? (BLOCK_TAGS[g.blockWhy] || '휴대폰만 기록') : EVENT ? '연습 판' : '서버 연결 안 됨'; // 기본 주소는 끝날 때 다시 연결해 기록한다
  tag.className = g.ranked ? 'ranked' : '';
}

// ---------- 진행 ----------
function canRoll() {
  return g.active && !g.rolling && !g.busy && !g.sheet && g.rollsLeft > 0 && !(g.dice && g.kept.every(Boolean));
}

/**
 * 이번 굴림의 눈 5개. 기록 판이면 서버가 굴려서 알려 준다(남긴 주사위는 그대로 온다). 기록 판이 아니면 여기서 정한다.
 * 돌려주는 값: 눈 배열 / 'adopted'(서버 기준으로 판을 다시 맞춤) / null(서버에 못 닿음)
 */
async function drawDice(idx) {
  const local = () => [0, 1, 2, 3, 4].map(i => (idx.includes(i) || !g.dice ? rand6() : g.dice[i]));
  if (!g.ticket) return local();
  const body = { token: g.ticket, name: getName(), cells: g.moves.map(m => m.c), n: ROLLS_PER_TURN - g.rollsLeft, keep: g.dice ? [...g.kept] : null };
  for (let k = 0; k < 2; k++) {
    try {
      const r = await api('/api/roll', body, 4000); // 4초 안에 답이 없으면 한 번 더 묻는다. 같은 굴림을 다시 물으면 서버는 굴려 둔 눈을 그대로 준다
      if (Array.isArray(r.dice)) return r.dice;
      if (r.error === 'out_of_sync' && r.state) { adopt(r.state); return 'adopted'; }
      if (r.error && r.error !== 'server') { // 표를 더 쓸 수 없음(만료·차단 등): 이 판은 기록 없이 이어 간다
        g.ticket = null; g.ranked = false; g.blocked = r.error === 'blocked'; g.blockWhy = r.why || '';
        setModeTag(); save();
        return local();
      }
    } catch { /* 연결 실패 → 한 번 더 */ }
    await wait(600);
  }
  return null;
}

/** 화면과 서버가 어긋났을 때(다른 기기에서 같은 판을 이어 한 경우 등) 서버 기준으로 다시 맞춘다 */
function adopt(st) {
  g.moves = st.moves || []; g.card = {};
  for (const m of g.moves) g.card[m.c] = scoreFor(m.c, m.d);
  g.rollsLeft = ROLLS_PER_TURN - (st.rolls || 0);
  g.dice = st.dice || null; g.kept = blankKept();
  g.rolling = false; g.busy = false; g.selected = null; g.lastCombo = null; g.groupKey = '';
  if (g.dice) stage.place(g.dice, g.kept); else stage.clear();
  g.shownTotal = totals(g.card).total;
  $('score').textContent = g.shownTotal;
  setSheet(false, true);
  save(); render();
}

// ---------- 꾹 눌러 세게 던지기(일반 주소) ----------
// 톡 누르면 바로 가볍게 굴리고, 꾹 누르면 버튼 아래 띠가 차오르며 손을 뗄 때 그만큼 세게 던진다.
const CHARGE_TAP = CUP ? 250 : 170, CHARGE_FULL = 650, CHARGE_MAX = 3400; // ms: 이보다 짧으면 톡 누름 / 여기서부터 이만큼 더 누르면 가득
const charge = { t0: 0, id: null, raf: 0, swallow: 0, late: null, release: null };
const clamp01 = v => Math.max(0, Math.min(1, v));
function chargeK() { return clamp01((performance.now() - charge.t0 - CHARGE_TAP) / CHARGE_FULL); }
function cancelCharge(thrown = false) {
  if (!charge.t0) return;
  charge.t0 = 0; cancelAnimationFrame(charge.raf);
  const b = $('btnMain'); b.classList.remove('charging', 'full'); b.style.removeProperty('--charge');
  if (!thrown) rattleStop();
}
/** 화면이 가려졌다(다른 앱·알림창·잠금): 누르던 것·흔들던 것은 굴리지 않고 접는다 */
function dropInput() { cancelCharge(); motion.abort(); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { dropInput(); fin.hiddenAt = Date.now(); return; }
  if (fin.hiddenAt && Date.now() - fin.hiddenAt > 10 * 60 * 1000 && $('winnerDlg').hidden) fin.shown = false; // 오래 나갔다 돌아오면 우승 축하 창을 다시 띄운다(홈 화면에 추가한 앱은 새로 열리지 않고 이어지므로)
  if ($('home').classList.contains('active')) refreshLeader();
}); // 돌아오면 1위를 다시 확인한다
window.addEventListener('pagehide', dropInput);
window.addEventListener('blur', dropInput);
function bindCharge(btn) {
  const tick = () => {
    if (!charge.t0) return;
    const k = chargeK();
    btn.style.setProperty('--charge', k.toFixed(3));
    btn.classList.toggle('charging', k > 0);
    if (k > 0) rattleTick(k);
    if (k >= 1 && !btn.classList.contains('full')) { btn.classList.add('full'); buzz(8); }
    if (performance.now() - charge.t0 > CHARGE_MAX) { charge.late = charge.id; return charge.release(); } // 이만큼 눌렀으면 손을 떼지 않아도 굴린다(손 뗌을 끝내 못 받아도 컵이 끝없이 흔들리지 않는다)
    charge.raf = requestAnimationFrame(tick);
  };
  btn.addEventListener('pointerdown', e => {
    if (g.selected || !canRoll() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    cancelCharge();
    charge.t0 = performance.now(); charge.id = e.pointerId; charge.late = null;
    try { btn.setPointerCapture(e.pointerId); } catch { /* 잡지 못해도 진행 */ }
    charge.raf = requestAnimationFrame(tick);
  });
  // 손을 뗐다: 버튼 위에서 뗐으면 굴리고, 버튼 밖으로 빼고 뗐으면 취소. (x 를 모르면 버튼 위에서 뗀 것으로 본다)
  const release = (x = null, y = 0) => {
    if (!charge.t0) return;
    const held = performance.now() - charge.t0, k = chargeK();
    const r = btn.getBoundingClientRect(), inside = x == null || (x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12);
    const thrown = inside && held >= CHARGE_TAP && canRoll();
    cancelCharge(thrown);
    if (held < CHARGE_TAP) return; // 톡 누름은 평소처럼 click 이 처리한다
    charge.swallow = performance.now() + 500; // 꾹 누른 뒤 따라오는 click 은 버린다(두 번 굴리지 않게)
    if (inside) { unlock(); roll('hold', k); }
  };
  charge.release = release;
  // 손 뗌 신호는 버튼이 아니라 창 전체에서 받는다(손가락이 버튼을 벗어났거나 버튼이 다시 그려져도 놓치지 않게)
  window.addEventListener('pointerup', e => {
    if (charge.late === e.pointerId) { charge.late = null; charge.swallow = performance.now() + 500; } // 한도까지 눌러 이미 굴린 뒤에 뗀 손: 따라오는 click 으로 또 굴리지 않는다
    if (charge.t0 && e.pointerId === charge.id) release(e.clientX, e.clientY);
  }, true);
  window.addEventListener('pointercancel', e => { if (charge.t0 && e.pointerId === charge.id) cancelCharge(); }, true);
  btn.addEventListener('lostpointercapture', e => { const t0 = charge.t0; setTimeout(() => { if (charge.t0 && charge.t0 === t0 && e.pointerId === charge.id) cancelCharge(); }, 0); });
  // 포인터 신호가 오지 않는 기기를 위한 예비: 화면에서 손가락이 모두 떨어졌는데도 누르는 중으로 남아 있으면 그 자리에서 뗀 것으로 처리한다
  // (포인터 신호는 늘 터치 신호보다 먼저 온다. 여기까지 왔는데 아직 누르는 중이면 포인터 신호를 못 받은 것이다)
  window.addEventListener('touchend', e => { if (!charge.t0 || e.touches.length) return; const t = e.changedTouches[0]; release(t?.clientX ?? null, t?.clientY ?? 0); }, true);
  window.addEventListener('touchcancel', e => { if (charge.t0 && !e.touches.length) cancelCharge(); }, true);
  btn.addEventListener('contextmenu', e => e.preventDefault()); // 길게 눌렀을 때 뜨는 메뉴 막기
}

/**
 * 던지는 모양(일반 주소에서만 갈린다). how: 'tap' 톡 누름 = 가볍게 굴림 / 'hold' 꾹 눌렀다 뗌 / 'shake' 흔들기. k: 세기 0~1
 * 눈은 서버가 정하므로 세기는 보이는 모습·소리·진동만 바꾼다.
 */
function throwStyle(how, k = 0) {
  if (!FEEL || !how) return { power: how === 'shake' ? 0.9 + 0.35 * k : 1, kick: 0, k: 0.4, buzz: 25, throwK: null };
  if (how === 'tap') k = 0;
  return { power: 1, kick: 0.6 * k, k, throwK: k, buzz: how === 'shake' ? [12 + Math.round(40 * k), 30, 15] : 8 + Math.round(45 * k) };
}

// ---------- 던지기 전 흔들기(일반 주소): 꾹 누르는 동안·폰을 흔드는 동안 주사위가 판 위를 굴러다닌다 ----------
const rattle = { on: false, last: 0 };
/** k: 세기 0~1. ax·az: 폰이 움직인 반대쪽으로 주사위가 쏠리는 가속도(흔들 때만) */
/** 같은 눈 4개를 남기고 마지막 하나만 굴리는 굴림인가(야추가 걸린 굴림) */
function dramaRoll() {
  if (!g.dice) return false;
  const keep = g.dice.filter((_, i) => g.kept[i]);
  return keep.length === 4 && new Set(keep).size === 1;
}
function rattleTick(k, ax = 0, az = 0, move = false) {
  const now = performance.now();
  if (!rattle.on) { rattle.on = true; $('btnMain').classList.add('rattling'); }
  // 주사위가 판 위를 굴러다니는 것은 폰을 흔들 때만(꾹 누를 때는 게이지만 찬다). 야추가 걸린 굴림은 슬로 모션을 위해 그대로 둔다
  if (CUP && stage?.cupHold) stage.cupHold([0, 1, 2, 3, 4].filter(i => !g.dice || !g.kept[i]), k); // 컵 시험: 컵에 담아 흔든다
  else if (move && !dramaRoll()) stage?.tumble?.([0, 1, 2, 3, 4].filter(i => !g.dice || !g.kept[i]), k, ax, az);
  if (now - rattle.last < 95 - 35 * k) return;
  rattle.last = now;
  sfx.rattle(k); buzz(5 + Math.round(6 * k));
}
/** 흔들기를 끝낸다. thrown: 이어서 던진다(굴러다니던 주사위는 그대로 두면 굴림이 이어받는다) / 아니면 제자리로 되돌린다 */
function rattleStop(thrown = false) {
  if (!rattle.on) return;
  rattle.on = false; $('btnMain').classList.remove('rattling');
  if (thrown) return;
  stage?.tumbleStop?.();
  stage?.cupCancel?.();
  if (g.active && g.dice && !g.rolling) showGroup({ quiet: true }); // 흔들면서 꺼 둔 금테를 되살린다
}

async function roll(how = '', k = 0, brief = false) {
  if (!canRoll()) { rattleStop(); return; }
  const style = throwStyle(how, k), power = style.power;
  // 컵 시험: 톡 누르거나 아주 짧게 흔들면 컵을 엎었다 들고(slam), 꾹 누르거나 오래 흔들면 흔들다 쏟는다(pour)
  const cup = CUP && stage?.cupRoll ? (CUP === '2' || (how === 'hold' && k > 0) || (how === 'shake' && !brief) ? 'pour' : 'slam') : '';
  const live = !cup && rattle.on && !!stage?.tumbling; // 흔들던 주사위를 그대로 이어서 굴린다(새로 던지는 소리·충격 없음)
  rattleStop(true);
  if (cup) stage.cupWait?.(); // 이 굴림이 컵을 이어받는다
  motion.armed = false; motion.calm = 0;
  unlock();
  const idx = [0, 1, 2, 3, 4].filter(i => !g.dice || !g.kept[i]);
  g.rolling = true;
  g.rollsLeft--;
  save(); // 굴리는 도중 새로고침해도 굴림 횟수는 이미 쓴 것으로 남는다
  render();
  if (cup) sfx.rattle(0.5); else if (!live) sfx.throwDice(style.k); // 누르는 즉시 소리·진동·굴림이 시작된다(눈은 굴러가는 동안 서버에서 받아 맞춘다)
  buzz(cup ? 8 : style.buzz);
  if (!g.ticketSettled) await g.ticketPromise; // 첫 굴림: 기록 판인지 정해진 뒤에 굴린다
  // 같은 눈 4개를 남기고 마지막 하나만 굴린다 = 야추가 걸린 굴림 → 슬로 모션·줌·긴장 소리
  const drama = !fx.reduced() && idx.length === 1 && new Set(g.dice.filter((_, i) => g.kept[i])).size === 1;
  if (drama) { sfx.tension(true); fx.cine(true); }
  const pending = drawDice(idx); // 기록 판의 눈은 서버가 정한다
  const slow = setTimeout(() => { if (g.rolling) $('hint').textContent = '서버 응답을 기다리고 있습니다. 통신 상태가 좋지 않습니다.'; }, 2000);
  pending.then(() => clearTimeout(slow), () => clearTimeout(slow));
  const values = cup
    ? await stage.cupRoll(idx, { mode: cup, values: pending, k: style.k, drama })
    : await stage.roll(idx, power, { drama, values: pending, kick: live ? 0 : style.kick, throwK: style.throwK });
  if (!g.active) return;
  if (!Array.isArray(values)) { // 눈을 받지 못함
    const drawn = await pending;
    if (drama) { sfx.tension(false); fx.cine(false); stage.setFocus?.(null); }
    if (drawn !== 'adopted') { // 서버에 닿지 못함: 이 굴림은 없던 일로 하고 다시 굴릴 수 있게 한다
      g.rolling = false; g.rollsLeft++;
      if (g.dice) stage.place(g.dice, g.kept); else stage.clear();
      save(); render();
      $('hint').textContent = '서버에 연결되지 않았습니다. 잠시 뒤 다시 굴려 주세요.';
    }
    return;
  }
  g.dice = values;
  if (idx.length === 5) g.kept = blankKept();
  const five = new Set(values).size === 1; // 다섯 개가 모두 같다
  if (drama && !five) { sfx.tension(false); sfx.miss(); fx.cine(false); stage.setFocus?.(null); }
  g.rolling = false;
  save();
  if (five) await yachtMoment();
  render();
  const big = five ? false : announce(); // 야추는 방금 크게 알렸다
  showGroup({ quiet: five, silent: big });
  const only = lastOpen();
  if (only && (g.rollsLeft === 0 || (FIXED[only] && scoreFor(only, g.dice) === FIXED[only]))) { // 마지막 한 칸: 다 굴렸거나 이미 나왔으면 바로 적는다
    await wait(big ? 1500 : 650);
    return autoScore();
  }
  if (g.rollsLeft === 0) { // 더 굴릴 수 없으면 점수표가 저절로 올라온다
    await wait(big ? 1500 : 650);
    if (g.active && g.dice && !g.rolling && !g.busy && g.rollsLeft === 0) { setSheet(true); render(); }
  }
}

/**
 * 야추가 나온 순간의 연출. 정적 속 "딱" → 주사위가 모여 하나씩 튀어 오름 → 다 같이 내려찍으며 폭죽·큰 글자·축하 음악.
 * 그동안은 조작을 받지 않는다(g.busy).
 */
async function yachtMoment() {
  const open = !('yacht' in g.card);
  const sub = open ? '같은 눈 다섯 개! 50점을 적을 수 있습니다' : '같은 눈 다섯 개!';
  g.busy = true;
  g.lastCombo = 'yacht'; // 뒤이은 일반 알림(announce)이 한 번 더 울리지 않게
  g.groupKey = ''; stage.mark?.([]); // 축하 안무 동안은 금테를 끈다
  render();
  const slam = at => {
    const w = innerWidth, h = innerHeight;
    sfx.yachtSlam();
    buzz([90, 40, 90, 40, 220]);
    fx.flash('#FFF3C4', 600, 0.5);
    const around = at.top != null ? { top: at.top, bottom: at.bottom } : null;
    const ty = around ? Math.max(around.top - 80, 90) : h * 0.3; // 큰 글자 한가운데 높이
    if (!around) fx.ring(at.x, at.y, { maxR: Math.max(w, h) * 0.6, ms: 1100, width: 2.5 }); // 3D 판에서는 천 위의 빛 고리가 대신한다
    fx.glow(w / 2, ty, { ms: 2800 });
    fx.title('야추!', { sub, ms: 2100, around });
    fx.burst(at.x, at.y, { count: 130, power: 700, up: 0.3, sparks: 16 });
    fx.glints(w * 0.08, ty - 90, w * 0.84, 180, { count: 12, ms: 2000 });
    fx.rain(3400, 9);
  };
  try {
    sfx.tension(false, true);
    sfx.yachtSnap();
    buzz(60);
    if (stage.celebrate && !fx.reduced()) {
      fx.flash('#FFFFFF', 240, 0.6);
      fx.cine(true);
      await wait(430); // 정적
      await stage.celebrate({
        onHop: (k, where) => {
          sfx.yachtHop(k);
          buzz(14);
          setTimeout(() => { const at = where(); fx.burst(at.x, at.y, { count: 12 + k * 3, power: 230, up: 0.5 }); }, 120);
        },
        onWind: () => sfx.yachtWind(),
        onSlam: slam,
      });
      await wait(1750);
      fx.cine(false);
      await stage.release();
    } else { // 3D 판이 없거나 움직임을 줄이도록 설정한 기기: 안무 없이 축하만
      await wait(350);
      const r = $('stage').getBoundingClientRect();
      slam({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      await wait(2000);
    }
  } finally {
    fx.cine(false);
    if (open) fx.pop(cellEls.yacht, 'wink');
    g.busy = false;
  }
}

/** 큰 조합이 나오면 알려 준다 (이미 적은 칸은 제외, 같은 조합은 한 차례에 한 번만) */
function announce() {
  const key = COMBOS.find(k => !(k in g.card) && scoreFor(k, g.dice) > 0);
  if (!key || key === g.lastCombo) return false;
  g.lastCombo = key;
  const pts = scoreFor(key, g.dice);
  sfx.combo();
  fx.banner(`${CAT[key].label}!`, { sub: `${pts}점을 적을 수 있습니다`, over: $('stage') });
  fx.burstAt($('stage'), { count: 30, power: 420 });
  buzz([20, 40, 20]);
  fx.pop(cellEls[key], 'wink');
  return true;
}

// ---------- 조합 알아보기 ----------
/**
 * 지금 눈에서 알아볼 만한 묶음 하나. { idx: 주사위 번호들, tier: 1(한 쌍·두 쌍) 2(같은 눈 3개·3개 연속) 3(큰 조합), key }
 * 이어지는 눈은 '연속' 칸이 하나라도 비어 있을 때만 알아본다(쓸 데가 없으면 표시하지 않는다).
 */
function findGroup(dice, card) {
  const by = {};
  dice.forEach((v, i) => (by[v] ??= []).push(i));
  const faces = Object.keys(by).map(Number).sort((a, b) => a - b);
  const kinds = faces.map(f => by[f]).sort((a, b) => b.length - a.length); // 같은 눈 묶음, 큰 것부터
  let run = [], cur = [];
  for (const f of faces) { cur = cur.length && f === cur[cur.length - 1] + 1 ? [...cur, f] : [f]; if (cur.length > run.length) run = cur; }
  const all = [0, 1, 2, 3, 4], runIdx = run.map(f => by[f][0]);
  const straight = !('smallStraight' in card) || !('largeStraight' in card);
  const made = (idx, tier, name) => { const ids = [...idx].sort(); return { idx, tier, key: `${name}:${ids.join('')}:${ids.map(i => dice[i]).join('')}` }; }; // key: 묶음이 그대로인지 견줄 때 쓴다
  // 금테는 '아직 비어 있는 조합 칸에 실제로 점수가 되는 묶음'에만 두른다(한 쌍·같은 눈 3개·3개 연속처럼 점수가 안 되는 것은 표시하지 않는다)
  if (kinds[0].length === 5) return made(all, 3, 'k5');
  if (run.length === 5 && straight) return made(all, 3, 'r5');
  if (kinds[0].length === 3 && kinds[1]?.length === 2 && !('fullHouse' in card)) return made(all, 3, 'fh');
  if (kinds[0].length === 4 && !('fourKind' in card)) return made(kinds[0], 3, 'k4');
  if (run.length === 4 && !('smallStraight' in card)) return made(runIdx, 3, 'r4');
  return null;
}
/**
 * 멈춘 주사위에서 묶음을 찾아 금테를 두른다. 새로 생기거나 커진 묶음이면 그 주사위들이 하나씩 살짝 뛴다(한 쌍은 테만).
 * quiet: 뛰지 않고 테만. silent: 뛰되 소리는 내지 않는다(큰 조합 알림음이 따로 울릴 때).
 */
function showGroup({ quiet = false, silent = false } = {}) {
  if (!EXTRA || !stage?.mark) return;
  const gr = g.dice ? findGroup(g.dice, g.card) : null;
  const fresh = (gr?.key || '') !== g.groupKey;
  g.groupKey = gr?.key || '';
  if (!gr) return stage.mark([]);
  const hop = !quiet && fresh && gr.tier >= 2 && !fx.reduced();
  stage.mark(gr.idx, { soft: gr.tier === 1, hop, onHop: k => { if (!silent) sfx.match(k); buzz(5); } });
}

// ---------- 점수 쌓이는 손맛 ----------
/** 이 칸 점수에 보탬이 된 주사위 번호들. 점수표 위에 줄 선 순서(눈이 작은 것부터) 그대로 */
function givers(key, dice) {
  const order = [0, 1, 2, 3, 4].sort((a, b) => dice[a] - dice[b] || a - b);
  if (scoreFor(key, dice) === 0) return [];
  if (CAT[key].face) return order.filter(i => dice[i] === CAT[key].face);
  if (key !== 'smallStraight') return order;
  // 4개 연속: 이어지는 눈에 든 주사위만, 눈마다 하나씩
  const faces = [...new Set(dice)].sort((a, b) => a - b);
  let run = [], cur = [];
  for (const f of faces) { cur = cur.length && f === cur[cur.length - 1] + 1 ? [...cur, f] : [f]; if (cur.length > run.length) run = cur; }
  return run.map(f => order.find(i => dice[i] === f));
}
/**
 * 점수를 적는 순간: 보탬이 된 주사위가 왼쪽부터 하나씩 톡 튀며 금빛 알을 칸으로 보내고,
 * 칸의 숫자가 그만큼씩 올라가며 음이 한 계단씩 높아진다. 다섯 개가 다 보태도 0.45초 안에 끝난다.
 */
async function giveDice(key, dice, pts, cell) {
  const list = givers(key, dice), sc = cell.querySelector('.cell-score');
  if (!list.length || !stage?.screenPos) return false;
  let sum = 0;
  const steps = list.map((i, k) => (FIXED[key] ? Math.round(pts * (k + 1) / list.length) : (sum += dice[i])));
  const gap = list.length > 3 ? 56 : 72;
  sc.textContent = 0;
  try {
    await Promise.all(list.map((i, k) => wait(k * gap).then(async () => {
      const from = stage.screenPos(i);
      stage.punch(i);
      if (from) await fx.orb(from, sc, 210);
      sc.textContent = steps[k];
      fx.pop(sc, 'tock');
      sfx.give(k);
      buzz(5);
    })));
  } finally { sc.textContent = pts; sc.classList.remove('tock'); }
  return true;
}

// ---------- 다음 목표 ----------
// 순위표에서 내 점수 바로 위 기록 하나만 보여 준다(전체 순위는 보여 주지 않는다 — 뒤처진 사람을 누르지 않게).
// 판을 시작할 때 순위표를 한 번 읽어 그 판 동안 쓴다. 넘으면 작게 알리고 그다음 기록으로 바뀐다.
const tg = { list: [], hold: 0, seq: 0, ready: false };
const MAX_CELL = { choice: 30, fourKind: 30, fullHouse: 30, smallStraight: 15, largeStraight: 30, yacht: 50 };
/** 남은 칸을 모두 가장 높게 채웠을 때의 합계. 이 점수 이상인 기록은 이번 판에 넘을 수 없다 */
function maxFinal(card) {
  let sum = 0, upper = 0;
  for (const c of CATEGORIES) {
    const v = c.key in card ? card[c.key] : c.face ? c.face * 5 : MAX_CELL[c.key];
    sum += v;
    if (c.face) upper += v;
  }
  return sum + (upper >= BONUS_AT ? BONUS : 0);
}
async function loadTargets() {
  if (!EXTRA) return;
  const me = getName(), seq = ++tg.seq;
  tg.list = []; tg.hold = 0; tg.ready = false;
  renderTarget();
  let rows = [];
  try { rows = (await api('/api/top')).rows || []; } catch { /* 순위표를 못 읽으면 내 최고 기록만 목표로 삼는다 */ }
  if (seq !== tg.seq || !g.active) return;
  const list = rows.filter(r => r.name !== me && r.score > 0).map(r => ({ name: r.name, score: r.score }));
  const mine = Math.max(getBest(), rows.find(r => r.name === me)?.score || 0);
  if (mine > 0) list.push({ name: '내 최고 기록', score: mine, me: true });
  list.sort((a, b) => a.score - b.score);
  if (rows.length && list.length) list[list.length - 1].top = true; // 순위표 맨 위 기록
  tg.list = list; tg.ready = true;
  renderTarget();
}
function renderTarget() {
  const el = $('target');
  if (!EXTRA || performance.now() < tg.hold) return; // '넘었습니다' 알림이 떠 있는 동안은 그대로 둔다
  const total = totals(g.card).total;
  const next = tg.list.find(t => t.score >= total);
  const prev = [...tg.list].reverse().find(t => t.score < total); // 지금까지 넘은 기록 가운데 가장 높은 것
  const who = t => (t.me ? t.name : `${t.name} 님`);
  let label = '', name = '', score = '', gap = '', fill = 0;
  if (!g.active || !tg.ready) { /* 판 밖이거나 순위표를 읽는 중: 빈 띠 */ }
  else if (!tg.list.length) name = '첫 기록에 도전하는 판입니다'; // 순위표에 다른 기록도, 내 기록도 없다
  else if (next && next.score < maxFinal(g.card)) {
    const base = prev ? prev.score : 0;
    label = '다음 목표'; name = who(next); score = `${next.score}점`;
    gap = next.score > total ? `${next.score - total}점 차` : '동점';
    fill = (total - base) / Math.max(1, next.score - base);
  } else if (!next) { // 목록의 기록을 모두 넘었다
    name = prev.top ? '지금 점수가 순위표 맨 위 기록보다 높습니다' : '내 최고 기록보다 높은 점수입니다'; fill = 1;
  } else if (prev) {  // 위 기록은 이번 판에 닿지 않는다 → 넘은 데까지만 조용히 보여 준다
    label = '넘은 기록'; name = who(prev); score = `${prev.score}점`; fill = 1;
  }                   // 넘은 기록도 없고 위 기록도 닿지 않으면 빈 띠
  el.classList.remove('hit');
  el.classList.toggle('done', !gap && !!name);
  $('tgLabel').textContent = label; $('tgLabel').hidden = !label;
  $('tgName').textContent = name;
  $('tgScore').textContent = score;
  $('tgGap').textContent = gap;
  $('tgFill').style.width = `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`;
}
/** 방금 적은 점수로(before → after) 넘은 기록이 있으면 알린다. 맨 위 기록을 넘은 것만 크게 알린다 */
function passTargets(before, after) {
  if (!EXTRA) return;
  const here = g.active && $('play').classList.contains('active') && totals(g.card).total === after;
  const passed = here ? tg.list.filter(t => t.score >= before && t.score < after) : [];
  if (!passed.length) return renderTarget();
  const el = $('target'), others = passed.filter(t => !t.me), top = passed.find(t => t.top);
  const text = top ? '순위표 맨 위 기록을 넘었습니다'
    : others.length < passed.length ? '내 최고 기록을 넘었습니다'
      : others.length === 1 ? `${others[0].name} 님 기록을 넘었습니다`
        : `${others[others.length - 1].name} 님 등 ${others.length}명의 기록을 넘었습니다`;
  $('tgLabel').hidden = true;
  $('tgName').textContent = text;
  $('tgScore').textContent = ''; $('tgGap').textContent = '';
  $('tgFill').style.width = '100%';
  el.classList.add('done');
  fx.pop(el, 'hit');
  tg.hold = performance.now() + 1700;
  setTimeout(renderTarget, 1750);
  const r = el.getBoundingClientRect();
  fx.glints(r.left, r.top - 3, r.width, r.height + 6, { count: 5, ms: 500, size: [7, 14] });
  buzz(12);
  if (!top) return sfx.pass();
  sfx.combo();
  fx.banner('1위 기록 돌파', { sub: top.me ? '순위표 맨 위에 있던 내 기록을 넘었습니다' : '지금 점수가 순위표 맨 위 기록보다 높습니다', ms: 1500, over: $('stage') });
  fx.burstAt($('score'), { count: 44, power: 430, sparks: 8 });
  buzz([20, 40, 20, 40, 60]);
}

function toggleKeep(i) {
  if (!g.active || g.rolling || g.busy || g.sheet || !g.dice || rattle.on) return; // 흔드는 중에는 남기기를 바꾸지 않는다
  if (g.rollsLeft === 0) return;
  unlock();
  g.kept[i] = !g.kept[i];
  stage.setKept(i, g.kept[i]);
  sfx.keep(g.kept[i]);
  buzz(8);
  save();
  render();
}

function select(key) {
  if (!g.active || g.rolling || g.busy || !g.sheet || !g.dice || key in g.card) return;
  unlock();
  g.selected = g.selected === key ? null : key;
  sfx.select();
  render();
}

/** 빈 칸이 하나만 남았으면 그 칸(마지막 차례). 고를 것이 없으니 저절로 적는다 */
const lastOpen = () => { const open = CATEGORIES.filter(c => !(c.key in g.card)); return open.length === 1 ? open[0].key : null; };
const FIXED = { smallStraight: 15, largeStraight: 30, yacht: 50 }; // 점수가 정해진 칸: 나왔으면 더 굴릴 이유가 없다

async function autoScore() {
  const key = lastOpen();
  if (!key || !g.active || !g.dice || g.rolling || g.busy) return;
  g.busy = true; g.auto = true;
  g.selected = key;
  setSheet(true);
  render();
  await wait(900); // 어느 칸에 몇 점이 적히는지 잠깐 보여 준다
  g.busy = false; g.auto = false;
  if (!g.active || !g.dice || g.selected !== key) return;
  return confirmScore();
}

async function confirmScore() {
  const key = g.selected;
  if (!key || !g.dice || g.busy) return;
  const pts = scoreFor(key, g.dice), dice = [...g.dice], before = totals(g.card).total;
  g.busy = true;
  g.card[key] = pts;
  g.moves.push({ c: key, d: [...g.dice] });
  g.dice = null; g.kept = blankKept(); g.rollsLeft = ROLLS_PER_TURN; g.selected = null; g.lastCombo = null; g.groupKey = '';
  save();
  render();

  const cell = cellEls[key];
  const lastTurn = Object.keys(g.card).length === TURNS;
  let gave = false;
  if (EXTRA && pts > 0 && !fx.reduced()) { try { gave = await giveDice(key, dice, pts, cell); } catch { /* 연출이 실패해도 진행은 그대로 */ } }
  fx.pop(cell, 'just');
  sfx.score(pts);
  buzz(pts >= 30 ? [15, 30, 40] : 12);
  if (pts >= 30) fx.burstAt(cell, { count: EXTRA && pts >= 50 ? 54 : 30, power: 380, sparks: EXTRA && pts >= 50 ? 10 : 0 });
  else if (EXTRA && pts >= 20) fx.burstAt(cell.querySelector('.cell-score'), { count: 12, power: 210 });
  const after = totals(g.card), total = after.total;
  const gotBonus = after.bonus > 0 && CAT[key].face && after.upper - pts < BONUS_AT; // 방금 적은 칸으로 보너스를 채웠다
  if (pts > 0) {
    fx.flyText(`+${pts}`, cell.querySelector('.cell-score'), $('score')).then(() => {
      fx.pop($('score'), 'bump');
      fx.countUp($('score'), g.shownTotal, total, gotBonus ? 800 : 450, () => sfx.tick());
      g.shownTotal = total;
      if (EXTRA && !lastTurn) setTimeout(() => passTargets(before, total), gotBonus ? 1500 : 380); // 합계가 다 올라간 뒤(보너스 알림과 겹치지 않게)
    });
  } else if (!lastTurn) renderTarget(); // 0점: 합계는 그대로지만 닿을 수 있는 기록이 줄었을 수 있다
  if (gotBonus) {
    await wait(450);
    sfx.combo();
    fx.banner('보너스!', { sub: `1~6 칸 합이 ${BONUS_AT}점 이상이라 ${BONUS}점을 더 받습니다`, over: $('stage') });
    fx.burstAt($('bonusBar'), { count: 44, power: 460, sparks: 10 });
    fx.pop($('bonusBar'), 'just');
    buzz([20, 40, 20, 40, 60]);
    await wait(900);
  }
  await wait(pts > 0 ? (gave ? 540 : 750) : 500); // 적힌 점수를 잠깐 보여 준 뒤(주사위가 점수를 보태는 연출을 했으면 그만큼 줄인다)
  const last = Object.keys(g.card).length === TURNS;
  await stage.clear();
  if (!last) setSheet(false);     // 점수표가 내려가고 판이 다시 넓어진다
  await wait(last ? 250 : 320);
  g.busy = false;
  if (last) return endGame();
  render();
}

async function startGame({ resume = false } = {}) {
  const name = getName();
  if (!name) return askName(() => startGame({ resume }));
  forgetTyping();
  unlock();
  music.start();
  const perm = motion.request(); // iOS 권한 창은 탭 직후에만 뜬다
  const saved = resume ? loadSaved() : null;
  setSheet(false, true);
  show('play');
  await ensureStage();
  await perm;
  motion.onLive = render;
  motion.sustain = FEEL; // 일반 주소: 흔드는 동안은 달그락거리다가, 흔들기를 멈추면 그 세기로 던진다
  motion.onShake = p => { cancelCharge(); roll('shake', clamp01((p - 0.9) / 0.35)); };
  motion.onShakeStart = () => { if (!canRoll() || g.selected) return false; cancelCharge(); unlock(); return true; };
  motion.onShakeMove = (k, lx, ly) => rattleTick(k, -lx * 9, ly * 9, true); // 폰이 오른쪽·위로 움직이면 주사위는 왼쪽·아래로 쏠린다
  motion.onShakeEnd = (k, brief) => roll('shake', k, brief);
  motion.onShakeAbort = () => rattleStop();
  motion.idle = () => !g.rolling && !g.busy;

  Object.assign(g, {
    active: true, card: {}, moves: [], dice: null, kept: blankKept(), rollsLeft: ROLLS_PER_TURN,
    rolling: false, busy: false, selected: null, lastCombo: null, sheet: false, ticket: null, ranked: false, held: false, blocked: false, ticketPromise: null, ticketSettled: false, ticketRetry: false, ticketAt: 0, groupKey: '',
  });
  if (saved) {
    Object.assign(g, { card: saved.card, moves: saved.moves, rollsLeft: saved.rollsLeft, ticket: saved.ticket, ranked: saved.ranked });
    g.ticketPromise = Promise.resolve({ token: saved.ticket });
    g.ticketSettled = true;
    let resync = null;
    if (saved.rolling) {
      // 굴리는 도중에 나갔던 판: 그 굴림은 쓴 것으로 친다. 기록 판이면 서버가 굴린 눈을 다시 받는다
      let vals = saved.ticket ? null : [0, 1, 2, 3, 4].map(i => (saved.dice && saved.kept[i] ? saved.dice[i] : rand6()));
      if (saved.ticket) {
        try {
          const r = await api('/api/roll', { token: saved.ticket, name, cells: saved.moves.map(m => m.c), n: ROLLS_PER_TURN - saved.rollsLeft, keep: saved.dice ? saved.kept : null });
          if (Array.isArray(r.dice)) vals = r.dice; else if (r.state) resync = r.state;
        } catch { /* 연결 안 됨 */ }
      }
      if (vals) { g.dice = vals; g.kept = saved.dice ? saved.kept : blankKept(); }
      else { g.rollsLeft = saved.rollsLeft + 1; if (saved.dice) { g.dice = saved.dice; g.kept = saved.kept; } } // 못 받았으면 그 굴림은 안 쓴 것으로
    } else if (saved.dice) { g.dice = saved.dice; g.kept = saved.kept; }
    if (resync) adopt(resync);
    if (g.dice) stage.place(g.dice, g.kept); else await stage.clear();
    setModeTag();
  } else {
    await stage.clear();
    $('modeTag').textContent = '';
    // 기록 판 표 발급 (행사 주소는 하루 3번, 못 받으면 연습 판. 기본 주소는 늘 발급 — 서버에 못 닿을 때만 기록 안 됨)
    g.ticketPromise = api('/api/start', { name })
      .then(r => { g.ticket = r.token || null; g.ranked = !!r.token; g.held = !!r.held; g.blocked = r.error === 'blocked'; g.blockWhy = r.why || ''; if (r.token) g.ticketAt = Date.now(); return r; })
      .catch(() => null)
      .then(r => { g.ticketSettled = true; if (g.active) { setModeTag(); save(); } return r; });
  }
  g.shownTotal = totals(g.card).total;
  $('score').textContent = g.shownTotal;
  if (g.dice && g.rollsLeft === 0) setSheet(true, true);
  save();
  render();
  showGroup({ quiet: true }); // 이어 하는 판: 놓인 주사위의 묶음에 금테만(뛰지 않는다)
  loadTargets();
  if (g.dice && g.rollsLeft === 0 && lastOpen()) autoScore();
}

function buildOverCard() {
  const box = $('overCard');
  box.innerHTML = '';
  for (const c of CATEGORIES) {
    const row = document.createElement('div');
    row.className = 'oc-row';
    row.append(c.face ? dieEl(c.face) : Object.assign(document.createElement('span'), { textContent: c.label }),
      Object.assign(document.createElement('b'), { textContent: g.card[c.key] ?? 0 }));
    box.appendChild(row);
  }
  const t = totals(g.card);
  $('overBonus').textContent = t.bonus ? `1~6 칸 합 ${t.upper}점 — 보너스 +${BONUS}점` : `1~6 칸 합 ${t.upper}점 — 보너스 없음 (${BONUS_AT}점부터)`;
  $('overBonus').classList.toggle('got', t.bonus > 0);
}

async function endGame() {
  g.active = false;
  renderTarget();
  motion.onShake = null; motion.active = false; rattleStop();
  save();
  const t = totals(g.card);
  const prevBest = getBest();
  const isNew = t.total > prevBest;
  if (isNew) localStorage.setItem(LS.best, t.total);
  if (g.ticket) localStorage.setItem(LS.pending, JSON.stringify({ token: g.ticket, name: getName(), cells: g.moves.map(m => m.c), at: g.ticketAt })); // 눈은 서버가 가지고 있다. 적은 칸 순서만 보낸다

  $('overKind').textContent = g.ranked ? '기록 판 결과' : EVENT ? '연습 판 결과' : '결과';
  $('finalScore').textContent = 0;
  $('overBest').textContent = '';
  $('overBest').classList.remove('new');
  $('btnSubmit').hidden = true;
  const msg = $('submitMsg');
  msg.className = 'submit-msg';
  msg.textContent = '';
  buildOverCard();
  show('over');

  await fx.countUp($('finalScore'), 0, t.total, Math.min(1600, 500 + t.total * 6), () => sfx.tick());
  fx.pop($('finalScore'), 'bump');
  sfx.gameOver(isNew);
  $('overBest').textContent = isNew ? (prevBest ? `내 최고 기록을 새로 썼습니다 (전에는 ${prevBest}점)` : '첫 기록입니다') : `내 최고 기록은 ${prevBest}점`;
  $('overBest').classList.toggle('new', isNew);
  if (isNew) { fx.rain(2200); fx.burstAt($('finalScore'), { count: 70, power: 620, sparks: 16 }); buzz([30, 50, 30, 50, 100]); }

  const r = await g.ticketPromise;
  if (g.active) return; // 그사이 새 판을 시작함
  if (g.ticket) return submit();
  // 기본 주소는 횟수 제한이 없으므로 표가 없는 까닭은 서버에 못 닿은 것뿐이다
  msg.textContent = g.held || r?.held ? HELD_MSG
    : g.blocked ? blockMsg()
    : !EVENT ? '서버에 연결되지 않아 이번 판은 순위표에 오르지 않았습니다.'
    : r?.closed ? '대회 기간이 끝나 연습 판으로 진행했습니다.'
      : r ? '오늘 기록 판 3번을 모두 써서 연습 판으로 진행했습니다. 순위표에는 오르지 않습니다.'
        : '서버에 연결되지 않아 연습 판으로 진행했습니다. 순위표에는 오르지 않습니다.';
}

/** 기록 판 결과 올리기. 실패하면 저장해 두었다가 다시 시도할 수 있다 */
async function submit() {
  const p = readJSON(LS.pending);
  const btn = $('btnSubmit'), msg = $('submitMsg');
  if (!p) return;
  btn.hidden = true;
  msg.className = 'submit-msg';
  msg.textContent = '순위표에 올리는 중입니다…';
  try {
    // 방금 받은 표라면 서버가 받아 줄 때(1분 뒤)까지 기다렸다 올린다
    const wait = p.at ? FRESH_MS - (Date.now() - p.at) : 0;
    if (wait > 0) await new Promise(res => setTimeout(res, wait));
    const r = await api('/api/submit', { token: p.token, name: p.name, cells: p.cells || [] });
    if (r.error === 'server') throw new Error('server');
    localStorage.removeItem(LS.pending);
    if (r.error) {
      msg.textContent = { expired: '시작한 지 3시간이 지나 순위표에 올릴 수 없습니다.', already_submitted: '이미 순위표에 올린 판입니다.', held: HELD_MSG, blocked: blockMsg() }[r.error]
        || '이 판은 순위표에 올릴 수 없습니다.';
      return;
    }
    msg.className = 'submit-msg ok';
    msg.textContent = r.improved ? `순위표에 올렸습니다. 지금 ${r.rank}위입니다.` : `순위표의 내 최고 기록 ${r.best}점이 그대로 ${r.rank}위입니다.`;
  } catch {
    msg.textContent = '순위표에 올리지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.';
    btn.textContent = '순위표에 다시 올리기';
    btn.hidden = false;
  }
}

// ---------- 순위표 ----------
function ago(ts) {
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return '방금 전';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

let boardReturn = 'home';
async function openBoard(from) {
  boardReturn = from;
  show('board');
  await loadBoard();
}
let boardData = null, boardTab = 'live';
async function loadBoard() {
  const list = $('boardList');
  const info = $('boardInfo');
  info.textContent = '불러오는 중…';
  try {
    const r = boardData = await api('/api/top');
    const w = r.ended && r.final?.[0];
    info.textContent = r.ended
      ? `대회는 12월 31일 자정에 끝났습니다.${w ? ` 최종 우승은 ${w.name} 님(${w.score}점)입니다.` : ''} 이제 횟수 제한 없이 자유롭게 즐기세요. 1월 1일 이후의 순위는 상품과 무관합니다.`
      : '이름마다 최고 점수 하나만 올라갑니다.' + (r.endAt ? ' 12월 31일 자정 마감.' : '');
    $('boardTabs').hidden = !r.ended;
    if (!r.ended) boardTab = 'live';
    renderBoard();
  } catch {
    boardData = null; $('boardTabs').hidden = true; list.innerHTML = '';
    info.textContent = '순위표를 불러오지 못했습니다. 새로고침을 눌러 주세요.';
  }
}
/** 순위표 그리기. 대회가 끝난 뒤에는 '지금 순위'(계속 바뀜)와 '대회 최종 순위'(마감 시각 기준, 고정)를 골라 본다 */
function renderBoard() {
  const list = $('boardList'), r = boardData, me = getName();
  if (!r) return;
  const final = boardTab === 'final' && r.ended, rows = (final ? r.final : r.rows) || [];
  $('tabLive').classList.toggle('on', !final); $('tabFinal').classList.toggle('on', final);
  list.innerHTML = '';
  if (!rows.length) {
    list.innerHTML = final ? '<li class="empty">마감까지 올라온 기록이 없습니다.</li>' : '<li class="empty">아직 올라온 기록이 없습니다.<br>첫 판을 마치면 1위로 시작합니다.</li>';
    return;
  }
  rows.forEach((row, i) => {
    const li = document.createElement('li');
    if (row.name === me) li.classList.add('me');
    if (i < 3) li.classList.add('top3', `r${i + 1}`);
    li.innerHTML = '<span class="rk"></span><div class="who"><div class="nm"></div><div class="meta"></div></div><span class="pt"></span>';
    li.querySelector('.rk').textContent = i + 1;
    li.querySelector('.nm').textContent = row.name;
    li.querySelector('.meta').textContent = final && i === 0 ? '최종 우승' : ago(row.ts);
    li.querySelector('.pt').textContent = row.score;
    list.appendChild(li);
  });
  list.parentElement.scrollTop = 0;
}

// ---------- 시작 화면 / 창 ----------
// ---------- 첫 화면: 현재 1위 명패 ----------
const lead = { key: null, pending: false, labelT: 0 };
/** 명패가 가려져 있는가(공지·이름 창이 떠 있거나 첫 화면이 아님) */
const leaderCovered = () => !$('home').classList.contains('active') || !$('noticeDlg').hidden || !$('nameDlg').hidden || !$('winnerDlg').hidden;
/** 명패 등장 연출: 내려앉기 + 왕관 떨어지기 + 점수 올라가기 + 금빛 반짝임. burst: 꽃가루까지(1위가 바뀌었을 때) */
function celebrateLeader(burst = false) {
  const el = $('leader');
  if (el.hidden || el.classList.contains('none') || el.classList.contains('wait')) return;
  if (leaderCovered()) { lead.pending = lead.pending || burst || 'in'; return; } // 가려져 있으면 드러날 때 보여 준다
  lead.pending = false;
  el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
  const to = Number(el.dataset.score) || 0;
  fx.countUp($('leaderScore'), Math.max(0, to - 60), to, fx.reduced() ? 0 : 900);
  const r = el.getBoundingClientRect();
  setTimeout(() => { if (!leaderCovered()) fx.glints(r.left, r.top, r.width, r.height, { count: burst ? 14 : 8, ms: 1700, size: [8, 20] }); }, 350);
  if (burst) setTimeout(() => { if (!leaderCovered()) fx.burstAt(el.querySelector('.leader-crown'), { count: 30, power: 330, sparks: 10 }); }, 520);
}
/** row: { name, score } | null(아직 기록 없음) | undefined(불러오는 중) */
function paintLeader(row, { final = false, changed = false } = {}) {
  const el = $('leader'), me = getName();
  const key = (final ? 'F|' : '') + (row === undefined ? 'wait' : row ? `${row.name}|${row.score}` : 'none');
  el.hidden = false;
  if (key === lead.key) { if (lead.pending) celebrateLeader(lead.pending === true); return; } // 그대로면 둔다(가려져 못 본 연출만 마저 보여 준다)
  lead.key = key;
  el.classList.toggle('wait', row === undefined);
  el.classList.toggle('none', row === null);
  el.classList.toggle('me', !!row && row.name === me);
  clearTimeout(lead.labelT);
  const label = final ? (row && row.name === me ? '최종 우승 · 나' : '최종 우승') : row && row.name === me ? '현재 1위 · 나' : '현재 1위';
  $('leaderLabel').textContent = changed ? '1위가 바뀌었습니다' : label;
  if (changed) lead.labelT = setTimeout(() => { $('leaderLabel').textContent = label; }, 4500);
  $('leaderName').textContent = row === undefined ? '불러오는 중…' : row ? row.name : final ? '대회가 끝났습니다. 마감까지 올라온 기록이 없습니다.' : '아직 없습니다. 첫 기록이 곧 1위입니다.';
  $('leaderScore').textContent = row ? row.score : '';
  el.dataset.score = row ? row.score : '';
  el.setAttribute('aria-label', row ? `${label} ${row.name} ${row.score}점. 순위표 보기` : '순위표 보기');
  fitHome();
  if (row) celebrateLeader(changed); // 처음 뜰 때, 1위가 바뀌었을 때, 점수가 올랐을 때
}
async function refreshLeader() {
  const cached = readJSON(LS.lead);
  if (lead.key === null) { // 지난번에 본 1위를 먼저 띄우고, 서버 답이 오면 고친다
    if (cached?.ended) setEnded(cached.row);
    paintLeader(cached ? cached.row : undefined, { final: !!cached?.ended });
  }
  try {
    const r = await api('/api/top');
    const ended = !!r.ended, top = ended ? r.final?.[0] : r.rows?.[0]; // 대회가 끝난 뒤에는 마감 시각 기준 최종 우승자(그 뒤의 순위와 무관하게 고정)
    const row = top ? { name: top.name, score: top.score } : null;
    const changed = !ended && !cached?.ended && !!(row && cached?.row && cached.row.name !== row.name); // 지난번에 본 1위와 사람이 다르다
    localStorage.setItem(LS.lead, JSON.stringify({ row, ended }));
    if (ended) setEnded(row);
    paintLeader(row, { final: ended, changed });
    showWinner();
  } catch { if (lead.key === 'wait') { $('leader').hidden = true; lead.key = null; fitHome(); } } // 연결이 안 되고 보여 줄 것도 없으면 접는다
}

// ---------- 대회가 끝난 뒤(행사 주소): 최종 우승 축하 창 + 자유롭게 즐기라는 안내 ----------
const fin = { ended: false, winner: null, shown: false, hiddenAt: 0 };
function setEnded(winner) {
  fin.ended = true; fin.winner = winner;
  if (!EVENT) return;
  if (!$('noticeDlg').hidden) { // 끝난 대회의 상품 공지는 접는다(대신 우승 축하 창이 뜬다)
    $('noticeDlg').hidden = true;
    if (!localStorage.getItem(LS.help)) openHelp();
  }
  $('homeQuotaLabel').textContent = '기록 판';
  $('homeNote').textContent = '대회는 12월 31일 자정에 끝났습니다. 이제 횟수 제한 없이 자유롭게 즐기세요. 1월 1일 이후의 순위는 상품과 무관합니다.';
  fitHome();
}
/** 게임을 열 때마다 한 번 띄운다(다른 창이 떠 있거나 첫 화면이 아니면 다음 기회에) */
function showWinner() {
  if (!EVENT || !fin.ended || !fin.winner || fin.shown) return;
  if (!$('home').classList.contains('active') || !$('nameDlg').hidden || !$('helpDlg').hidden || !$('noticeDlg').hidden || !$('confirmDlg').hidden) return;
  fin.shown = true;
  $('winnerCrown').innerHTML = $('leader').querySelector('.leader-crown').innerHTML;
  $('winnerName').textContent = fin.winner.name;
  $('winnerScore').textContent = fin.winner.score;
  $('winnerDlg').hidden = false;
  sfx.gameOver(true);
  fx.rain(3200, 9);
  setTimeout(() => { if (!$('winnerDlg').hidden) fx.burstAt($('winnerCrown'), { count: 44, power: 460, sparks: 16 }); }, 650);
}
function closeWinner() {
  $('winnerDlg').hidden = true;
  if (lead.pending) celebrateLeader(lead.pending === true);
}

async function refreshHome() {
  const name = getName();
  const saved = loadSaved();
  $('homeName').textContent = name || '-';
  $('homeBest').textContent = getBest() || '-';
  $('homeQuota').textContent = '-';
  $('btnStart').textContent = saved ? `하던 판 이어서 하기 (${Object.keys(saved.card).length + 1}번째 차례)` : '시작하기';
  $('btnNew').hidden = !saved;
  fitHome();
  refreshLeader();
  if (!name) return;
  try {
    const p = readJSON(LS.pending); // 지난번에 못 올린 기록이 있으면 조용히 다시 올린다
    if (p && p.name === name && !(p.at && Date.now() - p.at < FRESH_MS)) {
      const r = await api('/api/submit', { token: p.token, name: p.name, cells: p.cells || [] });
      if (r.error !== 'server') localStorage.removeItem(LS.pending);
    }
    const q = await api('/api/quota?name=' + encodeURIComponent(name));
    $('homeQuota').textContent = q.closed ? '마감' : q.unlimited ? '제한 없음' : `${q.remaining}번`;
    if (q.ended && !fin.ended) setEnded(fin.winner);
  } catch { $('homeQuota').textContent = '연결 안 됨'; }
}

// 아이폰은 글자를 적은 기록이 남아 있으면, 폰을 흔들 때 '입력 실행 취소' 창을 띄운다.
// 이름을 적은 뒤 그 기록을 지운다: 입력 칸을 새것으로 바꾸고, 빈 틀(iframe)을 넣었다 빼서
// 브라우저가 편집 기록을 비우게 한다.
function forgetTyping() {
  try {
    const old = $('nameInput');
    old.blur();
    const fresh = old.cloneNode(false);
    fresh.value = '';
    old.replaceWith(fresh);
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    f.style.cssText = 'position:fixed;left:-9px;top:-9px;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    document.body.appendChild(f);
    f.remove();
  } catch { /* 지우지 못해도 게임은 그대로 된다 */ }
}

// 아이폰·아이패드에서는 더 확실하게: 글자를 실제로 적었다면 화면을 한 번 새로 연다.
// 새로 열린 화면에는 편집 기록이 없어서 흔들어도 '입력 실행 취소' 창이 뜰 수 없다.
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let typedName = false;
function reloadIfTyped() {
  if (!IS_IOS || !typedName) return false;
  location.reload();
  return true;
}

let afterName = null;
function askName(next, cancelable = false) {
  afterName = next || null;
  $('nameInput').value = getName();
  $('nameCancel').hidden = !cancelable;
  $('nameReal').hidden = !EVENT;
  if (EVENT) $('nameInput').placeholder = '실명 (1~10자)';
  $('nameDlg').hidden = false;
  setTimeout(() => $('nameInput').focus(), 50);
}
function openHelp() {
  $('helpDlg').hidden = false;
  $('helpDlg').querySelector('.help-scroll').scrollTop = 0;
}
let afterHelp = null;
function closeHelp() {
  $('helpDlg').hidden = true;
  localStorage.setItem(LS.help, '1');
  const next = afterHelp; afterHelp = null;
  next?.();
  showWinner(); // 게임 방법에 가려 못 띄운 우승 축하 창
}
// ---------- 공지 알림창(1위 상품) ----------
// 행사 전용 주소에서만, 행사 마지막 날(한국 날짜)까지, 앱을 열 때 시작 화면에 띄운다. '오늘 하루 보지 않기'를 누르면 그날은 다시 띄우지 않는다.
const NOTICE_UNTIL = '2026-12-31';
const todayKST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()); // 2026-12-18 꼴
const NOTICE_REV = '#2'; // 공지 내용이 바뀌면 올린다: '오늘 하루 보지 않기'를 눌렀던 사람에게도 새 공지를 한 번 더 보여 준다
const noticeDue = () => EVENT && !fin.ended && todayKST() <= NOTICE_UNTIL && localStorage.getItem(LS.notice) !== todayKST() + NOTICE_REV;
function closeNotice(hideToday = false) {
  if (hideToday) localStorage.setItem(LS.notice, todayKST() + NOTICE_REV);
  $('noticeDlg').hidden = true;
  if (lead.pending) celebrateLeader(lead.pending === true); // 공지에 가려 못 본 1위 명패 연출을 이제 보여 준다
  showWinner();
  if (!localStorage.getItem(LS.help)) openHelp(); // 처음 온 사람은 이어서 게임 방법을 본다
}
/** 시작 화면에 들어왔을 때: 공지(볼 차례면) → 처음이면 게임 방법 */
function greet() {
  if (noticeDue()) $('noticeDlg').hidden = false;
  else if (!localStorage.getItem(LS.help)) openHelp();
}

let confirmYes = null;
function askConfirm(title, text, ok, yes) {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmOk').textContent = ok;
  confirmYes = yes;
  $('confirmDlg').hidden = false;
}

function renderSound() { document.body.classList.toggle('muted', !isEnabled()); }

// ---------- 이벤트 연결 ----------
function bind() {
  const tap = (id, fn) => $(id).addEventListener('click', e => { unlock(); fn(e); });
  tap('btnStart', () => { sfx.tap(); startGame({ resume: true }); });
  tap('btnNew', () => {
    const saved = loadSaved();
    if (saved?.ranked) askConfirm('하던 판을 버릴까요?', EVENT ? '기록 판이어서, 버려도 오늘 기록 판 한 번은 쓴 것으로 셉니다.' : '지금까지 적은 점수는 사라집니다.', '버리고 새로 시작', () => startGame());
    else startGame();
  });
  tap('btnAgain', () => { sfx.tap(); startGame(); });
  tap('btnMain', () => { if (performance.now() < charge.swallow) return; g.selected ? confirmScore() : roll(FEEL ? 'tap' : ''); });
  if (FEEL) bindCharge($('btnMain'));
  tap('btnSide', () => {
    if (!g.active || g.rolling || g.busy || !g.dice) return;
    g.selected = null;
    setSheet(!g.sheet);
    // 마지막 한 칸: 점수표만 열고 그 칸을 미리 골라 둔다. 적는 것은 아래 버튼을 눌러야 한다
    // (굴림이 남았는데 점수표를 보러 들어왔다가 저절로 적히면 안 된다. 저절로 적는 것은 다 굴렸을 때뿐)
    if (g.sheet && lastOpen()) g.selected = lastOpen();
    render();
  });
  tap('btnSubmit', submit);
  tap('btnExit', () => { sfx.tap(); motion.onShake = null; show('home'); refreshHome(); });
  tap('btnBoardHome', () => { sfx.tap(); openBoard('home'); });
  tap('leader', () => { sfx.tap(); openBoard('home'); });
  tap('btnBoardOver', () => { sfx.tap(); openBoard('over'); });
  tap('btnRefresh', loadBoard);
  tap('btnBack', () => { show(boardReturn); if (boardReturn === 'home') refreshHome(); });
  tap('btnHome', () => { sfx.tap(); show('home'); refreshHome(); });
  tap('btnRename', () => askName(null, true));
  tap('btnHelpHome', () => { sfx.tap(); openHelp(); });
  tap('btnHelpPlay', () => { sfx.tap(); openHelp(); });
  tap('helpClose', () => { sfx.tap(); closeHelp(); });
  tap('confirmNo', () => { $('confirmDlg').hidden = true; });
  tap('confirmOk', () => { $('confirmDlg').hidden = true; confirmYes?.(); });
  tap('nameCancel', () => { $('nameDlg').hidden = true; forgetTyping(); reloadIfTyped(); });
  $('nameForm').addEventListener('input', () => { typedName = true; });
  document.querySelectorAll('.sound-btn').forEach(b => b.addEventListener('click', () => {
    setEnabled(!isEnabled());
    renderSound();
    sfx.tap();
  }));
  $('nameForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = tidyName($('nameInput').value);
    if (!v) return;
    localStorage.setItem(LS.name, v);
    $('nameDlg').hidden = true;
    forgetTyping();
    if (reloadIfTyped()) return; // 다시 열리면 처음 화면(처음이면 게임 방법)부터 이어진다
    refreshHome();
    const next = afterName; afterName = null;
    if (!next) greet();                                                   // 처음 이름을 적은 뒤: 공지 → 게임 방법
    else if (!localStorage.getItem(LS.help)) { afterHelp = next; openHelp(); } // 시작을 누른 참이면 방법부터 보여 준다
    else next();
  });
  // 창 바깥(어두운 곳)을 누르면 닫기 — 이름 입력은 제외
  $('helpDlg').addEventListener('click', e => { if (e.target === $('helpDlg')) closeHelp(); });
  $('confirmDlg').addEventListener('click', e => { if (e.target === $('confirmDlg')) $('confirmDlg').hidden = true; });
  tap('noticeClose', () => { sfx.tap(); closeNotice(); });
  tap('noticeSkip', () => { sfx.tap(); closeNotice(true); });
  tap('winnerClose', () => { sfx.tap(); closeWinner(); });
  $('winnerDlg').addEventListener('click', e => { if (e.target === $('winnerDlg')) closeWinner(); });
  tap('tabLive', () => { sfx.tap(); boardTab = 'live'; renderBoard(); });
  tap('tabFinal', () => { sfx.tap(); boardTab = 'final'; renderBoard(); });
  $('noticeDlg').addEventListener('click', e => { if (e.target === $('noticeDlg')) closeNotice(); });
}

$('target').hidden = !EXTRA; // 다음 목표 띠: 연출을 켠 주소에서만 자리를 차지한다(판 도중에 높이가 바뀌지 않게 늘 같은 높이)
if (EVENT) { // 행사 주소: 하루 3판·마감 안내(기본 문구는 '모든 판이 기록됩니다')
  $('homeQuotaLabel').textContent = '오늘 남은 기록 판';
  $('homeNote').textContent = '기록 판은 하루 3번, 그 뒤로는 연습 판입니다. 이름마다 최고 점수 하나만 순위에 오르고, 12월 31일 자정에 마감합니다.';
}
buildUI();
bind();
guardViewport();
fitHome();
document.fonts?.ready.then(fitHome); // 글꼴이 늦게 오면 높이가 달라진다
renderSound();
refreshHome();
if (!getName()) askName(null);
else greet();
// 3D 엔진을 미리 받아 두어 '시작'을 눌렀을 때 바로 뜨게 한다
setTimeout(() => import('./stage3d.js?v=41').catch(() => {}), 300);

// 자동 점검용 손잡이(화면에는 영향 없음): 개발자 PC(localhost)에서만 연다. 공개 주소에서는 콘솔로 주사위를 바꿔치기할 수 없게 닫아 둔다.
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  window.__yacht = { g, motion, announce, render, yachtMoment, findGroup, givers, maxFinal, tg, renderTarget, passTargets, showGroup, EXTRA, get stage() { return stage; } };
}
