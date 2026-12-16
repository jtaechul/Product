import { CATEGORIES, previewScores, totals, UPPER_BONUS_AT } from './scoring.js?v=3';

// ---------- 설정 ----------
const GAME_MS = 30_000;
const ROLL_ANIM_MS = 400;
const RING_LEN = 2 * Math.PI * 31; // 타이머 링 둘레 (r=31)
const SHAKE_THRESHOLD = 15;   // m/s² 가속도 변화
const SHAKE_COOLDOWN = 500;
const API = new URLSearchParams(location.search).get('api') || 'https://speed-yacht.jtaechul.workers.dev';
const LS = { name: 'sy.name', best: 'sy.best' };

const $ = id => document.getElementById(id);
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

// ---------- 서버 ----------
async function api(path, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(API + path, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal }
      : { signal: ctrl.signal });
    return await res.json();
  } finally { clearTimeout(timer); }
}

// ---------- 공용 ----------
const getName = () => localStorage.getItem(LS.name) || '';
const getBest = () => Number(localStorage.getItem(LS.best) || 0);

function dieEl(v, cls = 'die') {
  const d = document.createElement('div');
  d.className = v ? cls : `${cls} blank`;
  d.dataset.v = v || '';
  for (let i = 0; i < 9; i++) {
    const p = document.createElement('i');
    if (v && PIPS[v].includes(i)) p.className = 'on';
    d.appendChild(p);
  }
  return d;
}
function setDie(el, v) {
  el.className = v ? 'die' : 'die blank';
  el.dataset.v = v || '';
  [...el.children].forEach((p, i) => p.classList.toggle('on', !!v && PIPS[v].includes(i)));
}
const rand6 = () => 1 + Math.floor(Math.random() * 6);

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
}

// ---------- 흔들기 ----------
// 권한 응답만 믿지 않고, 실제 센서 값이 한 번이라도 들어오면(live) 흔들기 사용 가능으로 본다.
const motion = {
  state: 'unknown', // granted | denied | unsupported
  live: false, listening: false,
  last: null, lastShake: 0, onShake: null, onLive: null,
  async request() {
    if (this.state !== 'unknown') return this.state;
    if (typeof DeviceMotionEvent === 'undefined' || !window.isSecureContext) return (this.state = 'unsupported');
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      // iOS: 반드시 탭 직후 호출해야 권한 창이 뜬다
      try { this.state = (await DeviceMotionEvent.requestPermission()) === 'granted' ? 'granted' : 'denied'; }
      catch { this.state = 'denied'; }
    } else {
      this.state = 'granted'; // Android 등은 권한 창 없이 동작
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
      if (delta > SHAKE_THRESHOLD && now - this.lastShake > SHAKE_COOLDOWN) {
        this.lastShake = now;
        this.onShake?.();
      }
    }
    this.last = cur;
  },
};

// ---------- 게임 상태 ----------
const g = {
  running: false, paused: false,
  card: {}, moves: [], dice: null, rolling: false,
  elapsed: 0, startedAt: 0, raf: 0,
  ticket: null, ticketPromise: null, result: null,
};

const diceEls = [];
const cellEls = {};

function buildPlayUI() {
  const dw = $('playDice');
  for (let i = 0; i < 5; i++) { const d = dieEl(0); diceEls.push(d); dw.appendChild(d); }
  const grid = $('grid');
  for (const c of CATEGORIES) {
    const b = document.createElement('button');
    b.className = c.face ? 'cell up' : 'cell lo';
    const label = c.face ? dieEl(c.face, 'mini') : Object.assign(document.createElement('span'), { textContent: c.label });
    if (c.face) b.setAttribute('aria-label', `${c.face} 눈`);
    b.append(label, document.createElement('b'));
    b.addEventListener('click', () => pick(c.key));
    cellEls[c.key] = b;
    grid.appendChild(b);
  }
  const hero = document.querySelector('.hero-dice');
  [6, 1, 4, 3, 5].forEach(v => hero.appendChild(dieEl(v)));
}

function renderBoard() {
  const preview = g.dice && !g.rolling ? previewScores(g.dice, g.card) : null;
  const maxV = preview ? Math.max(...Object.values(preview)) : 0;
  for (const c of CATEGORIES) {
    const el = cellEls[c.key];
    const b = el.querySelector('b');
    const used = c.key in g.card;
    el.classList.remove('best', 'zero');
    el.classList.toggle('used', used);
    if (used) { b.textContent = g.card[c.key]; el.disabled = true; continue; }
    if (preview) {
      const v = preview[c.key];
      b.textContent = v;
      el.disabled = false;
      if (v === 0) el.classList.add('zero');
      if (maxV > 0 && v === maxV) el.classList.add('best');
    } else {
      b.textContent = '';
      el.disabled = true;
    }
  }
  const t = totals(g.card);
  $('score').textContent = t.total;
  $('upperSum').textContent = t.upper;
  $('upperBar').style.width = `${Math.min(100, (t.upper / UPPER_BONUS_AT) * 100)}%`;
  $('upperBonus').classList.toggle('on', !!t.bonus);
  const canRoll = g.running && !g.paused && !g.dice && !g.rolling;
  $('btnRoll').disabled = !canRoll;
}

function renderTime() {
  const left = Math.max(0, GAME_MS - g.elapsed);
  const sec = Math.ceil(left / 1000);
  const warn = left <= 10_000;
  $('time').textContent = sec;
  $('time').classList.toggle('warn', warn);
  const arc = $('ringArc');
  arc.style.strokeDashoffset = (RING_LEN * (1 - left / GAME_MS)).toFixed(2);
  arc.classList.toggle('warn', warn);
}

function tick() {
  if (!g.running) return;
  if (!g.paused) {
    g.elapsed = performance.now() - g.startedAt;
    renderTime();
    if (g.elapsed >= GAME_MS) return endGame('time');
  }
  g.raf = requestAnimationFrame(tick);
}

function roll() {
  if (!g.running || g.paused || g.dice || g.rolling) return;
  g.rolling = true;
  const final = Array.from({ length: 5 }, rand6);
  navigator.vibrate?.(30);
  diceEls.forEach(d => { d.classList.remove('rolling'); void d.offsetWidth; d.classList.add('rolling'); });
  const flicker = setInterval(() => diceEls.forEach(d => setDie(d, rand6())), 70);
  renderBoard();
  setTimeout(() => {
    clearInterval(flicker);
    diceEls.forEach((d, i) => setDie(d, final[i]));
    if (!g.running) return;
    g.dice = final;
    g.rolling = false;
    renderBoard();
  }, ROLL_ANIM_MS);
}

function pick(key) {
  if (!g.running || g.paused || !g.dice || g.rolling || key in g.card) return;
  const v = previewScores(g.dice, g.card)[key];
  g.card[key] = v;
  g.moves.push({ c: key, d: g.dice });
  g.dice = null;
  const el = cellEls[key];
  el.classList.remove('set'); void el.offsetWidth; el.classList.add('set');
  diceEls.forEach(d => setDie(d, 0));
  renderBoard();
  if (Object.keys(g.card).length === CATEGORIES.length) endGame('full');
}

function pause() {
  if (!g.running || g.paused) return;
  g.paused = true;
  g.elapsed = performance.now() - g.startedAt;
  $('pause').hidden = false;
  renderBoard();
}
function resume() {
  if (!g.running || !g.paused) return;
  g.startedAt = performance.now() - g.elapsed;
  g.paused = false;
  $('pause').hidden = true;
  renderBoard();
}

async function startGame() {
  const name = getName();
  if (!name) return askName(startGame);
  const perm = await motion.request();
  Object.assign(g, {
    running: true, paused: false, card: {}, moves: [], dice: null, rolling: false,
    elapsed: 0, ticket: null, result: null,
  });
  // 기록 판 표 발급 (실패하면 연습 판)
  const tag = $('modeTag');
  tag.textContent = ''; tag.className = 'mode-tag';
  g.ticketPromise = api('/api/start', { name })
    .then(r => {
      g.ticket = r.token || null;
      tag.textContent = r.token ? `기록 판, 오늘 ${r.remaining}판 더` : '연습 판';
      tag.classList.toggle('ranked', !!r.token);
      return r;
    })
    .catch(() => { tag.textContent = '연습 판 (오프라인)'; return null; });

  const note = $('motionNote');
  const renderMotion = () => {
    $('btnRoll').textContent = motion.live ? '흔들거나 눌러서 굴리기' : '눌러서 굴리기';
    note.hidden = motion.live || perm === 'granted';
    note.textContent = perm === 'denied' ? '흔들기 권한이 꺼져 있어 버튼으로 굴립니다' : '이 기기는 흔들기를 지원하지 않아 버튼으로 굴립니다';
  };
  motion.onLive = renderMotion;
  renderMotion();
  motion.onShake = roll;

  diceEls.forEach(d => setDie(d, 0));
  $('pause').hidden = true;
  show('play');
  renderBoard();
  g.startedAt = performance.now();
  renderTime();
  cancelAnimationFrame(g.raf);
  g.raf = requestAnimationFrame(tick);
}

function endGame(reason) {
  if (!g.running) return;
  g.running = false;
  cancelAnimationFrame(g.raf);
  motion.onShake = null;
  g.dice = null; // 넣지 않은 눈은 버린다
  const t = totals(g.card);
  const prevBest = getBest();
  if (t.total > prevBest) localStorage.setItem(LS.best, t.total);

  $('overReason').textContent = reason === 'full' ? '12칸을 다 채웠습니다' : '시간이 끝났습니다';
  $('finalScore').textContent = t.total;
  const fin = $('finalScore');
  fin.classList.remove('pop'); void fin.offsetWidth; fin.classList.add('pop');
  $('overFilled').textContent = `${t.filled} / 12`;
  $('overBonus').textContent = t.bonus ? '+35' : `${t.upper} / ${UPPER_BONUS_AT}`;
  const isNew = t.total > prevBest;
  $('overBest').textContent = isNew ? '내 최고 기록을 새로 썼습니다' : `내 최고 기록은 ${prevBest}점`;
  $('overBest').classList.toggle('new', isNew);
  $('btnSubmit').hidden = true;
  const msg = $('submitMsg');
  msg.className = 'submit-msg';
  msg.textContent = '기록 판 확인 중…';
  show('over');

  Promise.resolve(g.ticketPromise).then(r => {
    if (g.running) return; // 이미 새 판 시작
    if (g.ticket) {
      $('btnSubmit').hidden = false;
      $('btnSubmit').disabled = false;
      msg.textContent = '';
    } else if (r?.closed) {
      msg.textContent = '이벤트 기간이 끝나 연습 판으로 진행됐습니다';
    } else if (r) {
      msg.textContent = '오늘 기록 판 3번을 모두 썼습니다. 이번 판은 연습이라 등록되지 않습니다';
    } else {
      msg.textContent = '서버에 연결되지 않아 연습 판으로 진행됐습니다';
    }
  });
}

async function submit() {
  const btn = $('btnSubmit');
  const msg = $('submitMsg');
  if (!g.ticket) return;
  btn.disabled = true;
  msg.className = 'submit-msg';
  msg.textContent = '등록 중…';
  try {
    const r = await api('/api/submit', { token: g.ticket, name: getName(), moves: g.moves });
    if (r.error) throw new Error(r.error);
    g.ticket = null;
    btn.hidden = true;
    msg.className = 'submit-msg ok';
    msg.textContent = r.improved ? `등록했습니다. 지금 ${r.rank}위입니다` : `등록했습니다. 최고 기록 ${r.best}점으로 ${r.rank}위를 지키고 있습니다`;
  } catch (e) {
    const known = { expired: '제한 시간(10분)이 지나 등록할 수 없습니다', already_submitted: '이미 등록한 판입니다' };
    msg.textContent = known[e.message] || '등록하지 못했습니다. 버튼을 다시 눌러 주세요';
    btn.disabled = !!known[e.message];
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
async function loadBoard() {
  const list = $('boardList');
  const info = $('boardInfo');
  info.textContent = '불러오는 중…';
  try {
    const r = await api('/api/top');
    const me = getName();
    info.textContent = r.closed ? '이벤트가 끝났습니다. 최종 순위입니다' : '이름마다 최고 점수 한 개만 올라갑니다. 12월 31일 자정 마감';
    list.innerHTML = '';
    if (!r.rows.length) {
      list.innerHTML = '<li class="empty">아직 올라온 기록이 없습니다.<br>첫 판을 올려 1위로 시작하세요.</li>';
      return;
    }
    r.rows.forEach((row, i) => {
      const li = document.createElement('li');
      if (row.name === me) li.classList.add('me');
      if (i < 3) li.classList.add('top3');
      li.innerHTML = '<span class="rk"></span><div class="who"><div class="nm"></div><div class="meta"></div></div><span class="pt"></span>';
      li.querySelector('.rk').textContent = i + 1;
      li.querySelector('.nm').textContent = row.name;
      li.querySelector('.meta').textContent = `${row.filled}칸 채움${row.bonus ? ', 윗줄 보너스' : ''}, ${ago(row.ts)}`;
      li.querySelector('.pt').textContent = row.score;
      list.appendChild(li);
    });
  } catch {
    info.textContent = '순위표를 불러오지 못했습니다. 새로고침을 눌러 주세요';
  }
}

// ---------- 시작 화면 / 닉네임 ----------
async function refreshHome() {
  const name = getName();
  $('homeName').textContent = name || '-';
  $('homeBest').textContent = getBest() || '-';
  $('homeQuota').textContent = '-';
  if (!name) return;
  try {
    const q = await api('/api/quota?name=' + encodeURIComponent(name));
    $('homeQuota').textContent = q.closed ? '마감' : `${q.remaining} / ${q.limit}`;
  } catch { $('homeQuota').textContent = '연결 안 됨'; }
}

let afterName = null;
function askName(next, cancelable = false) {
  afterName = next || null;
  $('nameInput').value = getName();
  $('nameCancel').hidden = !cancelable;
  $('nameDlg').hidden = false;
  setTimeout(() => $('nameInput').focus(), 50);
}

// ---------- 이벤트 연결 ----------
function bind() {
  $('btnStart').addEventListener('click', startGame);
  $('btnAgain').addEventListener('click', startGame);
  $('btnRoll').addEventListener('click', roll);
  $('btnSubmit').addEventListener('click', submit);
  $('btnBoardHome').addEventListener('click', () => openBoard('home'));
  $('btnBoardOver').addEventListener('click', () => openBoard('over'));
  $('btnRefresh').addEventListener('click', loadBoard);
  $('btnBack').addEventListener('click', () => { show(boardReturn); if (boardReturn === 'home') refreshHome(); });
  $('btnHome').addEventListener('click', () => { show('home'); refreshHome(); });
  $('btnRename').addEventListener('click', () => askName(null, true));
  $('nameCancel').addEventListener('click', () => { $('nameDlg').hidden = true; });
  $('nameForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('nameInput').value.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 10);
    if (!v) return;
    localStorage.setItem(LS.name, v);
    $('nameDlg').hidden = true;
    refreshHome();
    const next = afterName; afterName = null;
    next?.();
  });
  $('pause').addEventListener('click', resume);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('pagehide', pause);
}

buildPlayUI();
bind();
refreshHome();
if (!getName()) askName(null);
