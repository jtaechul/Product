// 오늘 탭: 아이별 진행 상황, 인증(소감·사진), 도장 대신 찍기·지우기, 잠긴 날 풀기.
import { clockLabel, doneLabel, watchLabel } from '/dom.js';
import { sproutStage, sproutMood, mountSprout } from '/sprout.js';
import { svgNode } from '/faces.js';
import { figureArt, plainMath } from '/quiz-art.js';
import { h, clear, api, state, run, button, noKids, kstToday, flash } from './shared.js';

const PROOF_WAIT = { check: '아직 하지 않았습니다', photo: '사진 인증을 기다립니다', note: '소감 인증을 기다립니다' };

function showPhoto(itemId, title) {
  const close = () => overlay.remove();
  const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-label': `${title} 인증 사진`, onclick: (e) => { if (e.target === overlay) close(); } },
    h('img', { src: `/api/photo/${itemId}`, alt: `${title} 인증 사진` }),
    button('닫기', close));
  document.body.append(overlay);
  overlay.querySelector('button').focus();
}

function photoThumb(item) {
  const gone = () => h('span', { class: 'gone' }, '사진은 보관 기간이 지나 지워졌습니다');
  const img = h('img', { src: `/api/photo/${item.id}`, alt: '', loading: 'lazy' });
  const thumb = h('button', { class: 'thumb', type: 'button', 'aria-label': `${item.title} 인증 사진 크게 보기`, onclick: () => showPhoto(item.id, item.title) }, img);
  img.addEventListener('error', () => thumb.replaceWith(gone()));
  return thumb;
}

// 문제에 딸린 그림(도형, 자, 그래프). 그림을 봐야 무엇을 묻는지 알 수 있는 문제가 있다.
function figure(f) {
  const art = f ? figureArt(f) : null;
  return art ? h('span', { class: 'fig', role: 'img', 'aria-label': '문제에 나온 그림' }, svgNode(art.viewBox, art.parts)) : null;
}

// 강의 뒤 퀴즈: 맞힌 수, 그리고 다 푼 뒤에는 틀린 문제의 고른 답과 정답
function quizLine({ total, solved, score }) {
  if (solved === 0) return null;
  return h('span', { class: 'item-quiz' }, solved < total ? `퀴즈 ${total}문제 중 ${solved}문제까지 풀었습니다` : `퀴즈 ${total}문제 중 ${score}문제를 맞혔습니다`);
}
function quizWrong({ total, solved, wrong }) {
  if (solved < total || wrong.length === 0) return null;
  return h('details', { class: 'item-wrong' }, h('summary', {}, '틀린 문제 보기'),
    h('ul', {}, wrong.map((w) => h('li', {}, w.q.split('|').map((part) => h('span', {}, plainMath(part))), figure(w.f),
      h('span', { class: 'picked' }, `고른 답: ${plainMath(w.picked)}`), h('b', {}, `정답: ${plainMath(w.answer)}`)))));
}

function itemRow(item, date, reload) {
  const sub = item.done
    ? doneLabel(item, date)
    : item.quiz ? (item.quiz.solved === item.quiz.total ? '퀴즈를 다 풀었고 도장만 남았습니다' : '강의와 퀴즈를 기다립니다') : PROOF_WAIT[item.proof] || PROOF_WAIT.check;
  const toggle = () => run(async () => {
    if (item.done && !window.confirm(`"${item.title}" 도장을 지울까요? ${item.quiz && item.quiz.solved ? '소감과 푼 퀴즈도 함께 지워져서, 아이가 새 문제를 다시 풀게 됩니다.' : '인증 사진과 소감도 함께 지워집니다.'}`)) return false;
    const r = await api('POST', `/api/parent/items/${item.id}/${item.done ? 'undo' : 'done'}`, {});
    await reload();
    if (r.reopened) flash('도장을 지우고 이날 잠금도 풀었습니다. 아이가 다시 찍고 알릴 수 있습니다');
  });
  return h('div', { class: item.done ? 'item done' : 'item' },
    item.subject ? h('span', { class: 'tag hand', dataset: { s: item.subject } }, item.subject) : null,
    h('div', { class: 'item-words' },
      h('span', { class: 'item-title hand' }, item.title),
      h('span', { class: 'item-sub' }, sub),
      item.quiz ? quizLine(item.quiz) : null,
      item.note ? h('span', { class: 'item-note' }, item.note) : null,
      item.done && item.watchSec != null ? h('span', { class: 'item-watch' }, `EBS에 다녀온 시간 ${watchLabel(item.watchSec)}`) : null),
    item.hasPhoto ? photoThumb(item) : null,
    button(item.done ? '지우기' : '대신 찍기', toggle, 'small'),
    item.quiz ? quizWrong(item.quiz) : null);
}

// 한 아이의 하루 카드. 기록 탭에서도 쓴다.
export function kidDayCard(kid, date, reload) {
  const mini = h('div', { class: 'mini' });
  mountSprout(mini, { stage: sproutStage(kid.done, kid.total), mood: sproutMood(kid.done, kid.total), sent: kid.status === 'reported' });
  let badge = null;
  if (kid.status === 'reported') badge = h('span', { class: 'badge sent' }, `${clockLabel(kid.reportedAt)}에 다 했다고 알렸습니다`);
  else if (date !== kstToday()) badge = null; // 지난 날에는 "알리기만 남았다" 같은 진행 안내를 붙이지 않는다
  else if (kid.total > 0 && kid.done === kid.total) badge = h('span', { class: 'badge ok' }, '다 끝냈고 알리기만 남았습니다');
  else if (kid.total > 0 && kid.done === 0) badge = h('span', { class: 'badge wait' }, '아직 시작하지 않았습니다');
  const unlock = () => run(async () => {
    if (!window.confirm(`${kid.name}의 이날 잠금을 풀까요? 아이가 다시 고칠 수 있게 됩니다.`)) return false;
    await api('POST', '/api/parent/days/reopen', { kid: kid.id, date });
    await reload();
  }, '잠금을 풀었습니다');
  return h('section', { class: 'card' },
    h('div', { class: 'kid-head' }, mini,
      h('div', { class: 'kid-name' },
        h('h2', { class: 'hand' }, kid.name, h('small', {}, kid.grade ? `${kid.grade}학년` : '학년 미입력')),
        badge),
      h('span', { class: 'count hand' }, `${kid.done} / ${kid.total}`)),
    kid.total === 0
      ? h('p', { class: 'empty' }, kid.status === 'none' ? '이날은 기록이 없습니다.' : '이날은 과제가 없는 쉬는 날입니다.')
      : h('div', { class: 'items' }, kid.items.map((item) => itemRow(item, date, reload))),
    kid.status === 'reported' ? h('div', { class: 'rowline end' }, button('잠금 풀기', unlock, 'small')) : null);
}

export async function renderToday(root) {
  const draw = async () => {
    const over = await api('GET', '/api/parent/overview');
    state.kids = over.kids.map((k) => ({ id: k.id, name: k.name, grade: k.grade }));
    clear(root);
    if (over.kids.length === 0) { root.append(noKids()); return; }
    for (const kid of over.kids) root.append(kidDayCard(kid, over.date, () => run(draw)));
    root.append(h('div', { class: 'rowline end' }, button('새로 고침', () => run(draw, '새로 고쳤습니다'))));
  };
  await run(draw);
  return () => run(draw); // 화면으로 돌아왔을 때 다시 불러오는 함수
}
