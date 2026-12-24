// EBS 초등 사이트의 학년별 강좌 목록을 모아 src/data/ebs-catalog.js 내용을 만든다.
// 실행: node tools/collect-ebs.mjs > src/data/ebs-catalog.js   (진행 상황과 통계는 화면에 따로 나온다)
// 로그인 없이 누구나 볼 수 있는 목록 화면만 읽고, 요청 사이에 1초씩 쉰다. 사용자 정보는 보내지 않는다.
import { pathToFileURL } from 'node:url';
import rules from '../src/data/ebs-rules.js';

const ORIGIN = 'https://primary.ebs.co.kr';
const GRADE_CODE = { 1: '21000009', 2: '21000010', 3: '21000011', 4: '21000012', 5: '21000013', 6: '21000014' };
const PAGE_SIZE = 30;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };

export function listUrl(grade, page) {
  if (!GRADE_CODE[grade]) throw new Error(`없는 학년: ${grade}`);
  return `${ORIGIN}/course/grade/list?tab=${grade}s&clsfsSysId=${GRADE_CODE[grade]}&page=${page}&sortSequence=5`;
}

function decode(text) {
  return text.replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/g, (m, name) => ENTITIES[name] ?? m)
    .replace(/\s+/g, ' ').trim();
}

// 강좌 이름(과 목록에 적힌 과목 이름)으로 과목을 가른다. 두 과목 이상에 걸치면 '기타'.
export function classifySubject(title, ruleSet, listSubject = '') {
  const has = (subject) => ruleSet.subjectKeywords[subject].some((word) => title.includes(word));
  if (has('방학생활')) return '방학생활';
  if (ruleSet.listSubjects[listSubject]) return ruleSet.listSubjects[listSubject];
  const hits = Object.keys(ruleSet.subjectKeywords).filter((subject) => subject !== '방학생활' && has(subject));
  return hits.length === 1 ? hits[0] : '기타';
}

export function parseTotal(html) {
  const m = /총\s*<em>(\d+)<\/em>\s*건/.exec(html);
  return m ? Number(m[1]) : null;
}

// 목록 화면에서 강좌 줄을 읽는다. 읽을 수 없는 줄은 건너뛴다.
export function parseCourseList(html, grade) {
  const courses = []; const seen = new Set();
  for (const chunk of html.split('<span class="subject_name">').slice(1)) {
    const id = /course\/view\?courseId=(\d+)/.exec(chunk);
    const name = /<div class="product_title">[\s\S]*?<strong>([\s\S]*?)<\/strong>/.exec(chunk);
    const count = /(\d+)\s*(?:&#47;|\/)\s*(\d+)\s*<br/.exec(chunk);
    if (!id || !name || !count || seen.has(id[1])) continue;
    const title = decode(name[1]);
    const lectures = Number(count[1]) || Number(count[2]); // 올라온 강의 수(없으면 예정 수)
    if (!title || lectures < 1) continue;
    const listSubject = decode((/^\s*<span>([^<]*)<\/span>/.exec(chunk) || [])[1] || '');
    const group = /<div class="product_txbk">[\s\S]*?\(([^()]*?)\s*\/[^()]*\)\s*<\/a>/.exec(chunk);
    const term = /\d\s*-\s*([12])(?!\d)/.exec(title) || /([12])\s*학기/.exec(title);
    seen.add(id[1]);
    courses.push({
      courseId: id[1], title, subject: classifySubject(title, rules, listSubject), grade,
      semester: term ? Number(term[1]) : null, lectures, series: group ? decode(group[1]) : '',
      complete: /\(완강\)/.test(chunk.slice(count.index, count.index + 200)),
    });
  }
  return courses;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPage(grade, page) {
  const res = await fetch(listUrl(grade, page), { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36', 'Accept-Language': 'ko' } });
  if (!res.ok) throw new Error(`${grade}학년 ${page}쪽: 응답 ${res.status}`);
  return res.text();
}

async function collect() {
  const all = [];
  for (const grade of [1, 2, 3, 4, 5, 6]) {
    const first = await fetchPage(grade, 1);
    const total = parseTotal(first);
    const pages = Math.max(1, Math.ceil((total || PAGE_SIZE) / PAGE_SIZE));
    const byId = new Map(parseCourseList(first, grade).map((c) => [c.courseId, c]));
    for (let page = 2; page <= pages; page += 1) {
      await sleep(1000);
      for (const c of parseCourseList(await fetchPage(grade, page), grade)) if (!byId.has(c.courseId)) byId.set(c.courseId, c);
    }
    const list = [...byId.values()];
    const bySubject = {};
    for (const c of list) bySubject[c.subject] = (bySubject[c.subject] || 0) + 1;
    console.error(`${grade}학년: 화면의 전체 ${total}개, 읽은 것 ${list.length}개`, JSON.stringify(bySubject));
    all.push(...list);
    await sleep(1000);
  }
  const lines = all.map((c) => `  ${JSON.stringify(c)},`).join('\n');
  process.stdout.write(`// EBS 초등 강좌 목록(1~6학년). tools/collect-ebs.mjs 가 만든 파일이라 손으로 고치지 않는다.\n// 받은 날: ${new Date().toISOString().slice(0, 10)}\nexport default [\n${lines}\n];\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  collect().catch((err) => { console.error(err.message); process.exit(1); });
}
