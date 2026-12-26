// EBS가 열리지 않을 때 입장권 자리에 보여 주는 안내. 아이폰 설정을 바꾸는 그림은 부모 화면의 EBS 탭도 함께 쓴다.
import { h } from '/dom.js';
import { svgNode } from '/faces.js';

const INK = '#1E2A5A';
const pen = (width, color = INK) => ({ fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });

// 애플 기기면 그 이름, 아니면 null. 아이패드의 사파리는 자기를 맥이라고 적으므로 손가락으로 누르는 화면인지로 가른다.
export function appleDevice() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return '아이폰';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return '아이패드';
  return /Macintosh/.test(ua) ? '맥' : null;
}

// ───────── 아이폰 설정 그림 ─────────
// 부모가 설정 앱에서 같은 줄을 바로 찾도록, 설정 화면의 줄 모양 그대로 누를 차례대로 늘어놓는다.
const ICONS = {
  me: ['0 0 44 44', [['circle', { cx: 22, cy: 22, r: 22, fill: '#B9BFCC' }], ['circle', { cx: 22, cy: 17, r: 7.6, fill: '#fff' }], ['path', { d: 'M8.6 35.6a14 11.4 0 0 1 26.8 0a22 22 0 0 1 -26.8 0z', fill: '#fff' }]]],
  cloud: ['0 0 30 30', [['rect', { x: 0.75, y: 0.75, width: 28.5, height: 28.5, rx: 7, fill: '#fff', stroke: '#D5D9E2', 'stroke-width': 1.5 }],
    ['path', { d: 'M9.4 20.6a3.9 3.9 0 0 1 -.3 -7.8a5.6 5.6 0 0 1 10.6 -1.2a4.6 4.6 0 0 1 1 9z', fill: '#3C97F0' }]]],
  relay: ['0 0 30 30', [['rect', { x: 0.75, y: 0.75, width: 28.5, height: 28.5, rx: 7, fill: '#fff', stroke: '#D5D9E2', 'stroke-width': 1.5 }], ['circle', { cx: 15, cy: 15, r: 8.6, ...pen(1.7, '#3478F6') }],
    ['ellipse', { cx: 15, cy: 15, rx: 3.7, ry: 8.6, ...pen(1.7, '#3478F6') }], ['path', { d: 'M6.6 15h16.8', ...pen(1.7, '#3478F6') }]]],
};
const icon = (name) => h('span', { class: `ios-ico ${name}` }, svgNode(...ICONS[name]));
const more = () => h('span', { class: 'ios-more' }, svgNode('0 0 8 14', [['path', { d: 'M1.2 1.2l5.6 5.8l-5.6 5.8', ...pen(2, '#B4B7BF') }]]));

// 비공개 릴레이는 줄이 아니라 iCloud 화면 맨 아래쪽 "iCloud+ 기능" 묶음의 칸이다. 옆 칸까지 같은 자리에 그려 찾기 쉽게 한다.
const tile = (text, state) => h('span', { class: state ? 'ios-tile here' : 'ios-tile' },
  state ? icon('relay') : h('span', { class: 'ios-ico blank' }), h('span', { class: 'ios-name' }, h('b', {}, text), state ? h('small', {}, state) : null));

export function relayPanel(device) {
  const label = (text, where) => h('span', { class: 'ios-name' }, h('b', {}, text), where ? h('small', {}, where) : null);
  const app = device === '맥' ? '시스템 설정' : '설정 앱';
  return h('div', { class: 'ios' },
    h('p', { class: 'ios-title' }, `${app}에서 차례로 누르세요`),
    h('ol', {},
      h('li', {}, icon('me'), label('내 이름', '맨 위에 있어요'), more()),
      h('li', {}, icon('cloud'), label('iCloud'), more()),
      h('li', { class: 'ios-find' }, label('iCloud+ 기능', '맨 아래쪽까지 내리세요'),
        h('span', { class: 'ios-tiles' }, tile('가족'), tile('Apple 초대'), tile('비공개 릴레이', '켬'), tile('나의 이메일 가리기'))),
      h('li', {}, label('비공개 릴레이'), h('span', { class: 'ios-switch' })),
      h('li', { class: 'ios-tap' }, label('비공개 릴레이 끄기'))));
}

// ───────── 입장권 자리의 안내 ─────────

const DOOR = [
  ['path', { d: 'M12 137h126', ...pen(4) }],
  ['rect', { x: 32, y: 10, width: 86, height: 127, rx: 9, fill: INK }],
  ['rect', { x: 41, y: 19, width: 68, height: 118, rx: 3, fill: '#8FC7F0' }],
  ['rect', { x: 51, y: 30, width: 48, height: 42, rx: 5, fill: '#C9E6FB', stroke: INK, 'stroke-width': 3 }],
  ['rect', { x: 51, y: 86, width: 48, height: 39, rx: 5, fill: '#C9E6FB', stroke: INK, 'stroke-width': 3 }],
  ['circle', { cx: 104, cy: 93, r: 4, fill: '#FFE45C', stroke: INK, 'stroke-width': 2.4 }],
  ['path', { d: 'M75 36l-19 15M75 36l19 15', ...pen(2.6) }],
  ['circle', { cx: 75, cy: 36, r: 3.2, fill: INK }],
  ['rect', { x: 43, y: 50, width: 64, height: 28, rx: 6, fill: '#FFFDF2', stroke: INK, 'stroke-width': 3 }],
  ['text', { x: 75, y: 70, 'text-anchor': 'middle', 'font-size': 17, 'font-family': "Jua, Gaegu, sans-serif", fill: INK }, '쉬는 중'],
];
const NO_WIFI = [
  ['path', { d: 'M22 62a76 76 0 0 1 106 0', ...pen(9, '#B9CCD8') }], ['path', { d: 'M42 84a48 48 0 0 1 66 0', ...pen(9, '#B9CCD8') }],
  ['path', { d: 'M60 104a22 22 0 0 1 30 0', ...pen(9, '#B9CCD8') }], ['circle', { cx: 75, cy: 121, r: 7, fill: '#B9CCD8' }],
  ['path', { d: 'M36 124L114 34', ...pen(9, '#D7263D') }],
];

const PAGES = {
  relay: (device) => ({
    title: `${device || '아이폰'} 설정을 바꿔\u00a0주세요`,
    say: ['엄마 아빠에게 보여 주세요. 한\u00a0번만 바꾸면 돼요.', `${device || '아이폰'}의 "비공개 릴레이"가 켜져 있으면 EBS가 접속을 막을 때가 있어요. 그때 하얀 화면에 Forbidden이라고 나와요.`],
    fine: '비공개 릴레이는 사이트에 인터넷 주소를 숨기는 기능이에요. 꺼도 인터넷은 그대로 되고, 언제든 다시 켤 수 있어요.',
    retry: '껐어요. 다시 확인하기', force: '그냥 열어 보기',
  }),
  shut: () => ({
    title: 'EBS 문이 잠깐\u00a0닫혔어요', say: ['앱이 고장 난 것은 아니에요. 문이 열리면 바로 알려 줄게요.', '그동안 다른 과제를 먼저 해도 돼요.'],
    art: DOOR, wait: '저절로 다시 확인하고 있어요', retry: '지금 다시 확인하기', force: '그래도 열어 보기',
  }),
  offline: () => ({
    title: '인터넷이 끊겼어요', say: ['와이파이나 데이터가 켜져 있는지 봐 주세요.'],
    art: NO_WIFI, wait: '연결되면 저절로 이어져요', retry: '지금 다시 확인하기',
  }),
  help: () => ({
    title: '하얀 화면에 영어만 나왔나요?', say: ['EBS가 그 접속을 잠깐 막은 거예요. 앱이 고장 난 것은 아니에요.'],
    art: DOOR, tips: ['조금 기다렸다가 다시 눌러요.', '휴대전화면 와이파이를 끄고 데이터로 눌러 봐요.'], retry: '다시 확인하기',
  }),
};

// kind 는 relay·shut·offline·help. character 는 새싹이 그림, forceLink 는 막혔어도 열어 보는 링크를 만드는 함수,
// onGuide 를 주면 아이폰 설정 안내로 가는 단추가 붙는다. note 는 다시 확인했는데 그대로일 때의 한마디.
export function gateTicket({ kind, kicker, device, character, busy, note, onRetry, forceLink, onGuide }) {
  const page = PAGES[kind](device);
  const stub = [];
  if (kind === 'relay') stub.push(relayPanel(device), h('p', { class: 't-small' }, '5번에서 "내일까지 끄기"를 고르면 하루 안에 다시 켜져요.'));
  if (page.art) stub.push(h('span', { class: 'g-art' }, svgNode('0 0 150 146', page.art)));
  if (page.wait) stub.push(h('p', { class: 'g-wait' }, page.wait));
  if (page.tips) stub.push(h('ul', { class: 'g-tips' }, page.tips.map((t) => h('li', {}, t))));
  if (note) stub.push(h('p', { class: 'g-note', role: 'status' }, note));
  stub.push(h('button', { class: 't-go', type: 'button', disabled: busy, 'aria-busy': busy ? 'true' : null, onclick: onRetry }, busy ? '확인하고 있어요' : page.retry));
  if (page.force) stub.push(forceLink(page.force));
  if (onGuide) stub.push(h('button', { class: 'linkish', type: 'button', onclick: onGuide }, `${device} 설정도 확인하기`));
  return h('div', { class: 'ticket gate', id: 'gate', dataset: { kind } },
    h('div', { class: 't-body' }, h('p', { class: 't-kind' }, kicker), h('h2', { class: 'g-title' }, page.title), character,
      h('div', { class: 'g-say' }, page.say.map((t) => h('p', {}, t)), page.fine ? h('p', { class: 'g-fine' }, page.fine) : null)),
    h('div', { class: `t-stub ${kind === 'relay' ? '' : 'mid'}`.trim() }, stub));
}
