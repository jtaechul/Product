// EBS 초등 강좌 화면에서 강의 이름과 선생님 이름을 모아 src/data/ebs-lectures.js 내용을 만든다.
// 실행: node tools/collect-ebs-lectures.mjs > src/data/ebs-lectures.js   (진행 상황은 화면에 따로 나온다)
// 커리큘럼 제안에 나올 수 있는 강좌만 읽는다. 로그인 없이 누구나 볼 수 있는 강좌 화면만 읽고,
// 요청 사이에 1초씩 쉰다. 사용자 정보는 보내지 않는다.
import { pathToFileURL } from 'node:url';
import { proposeCurriculum } from '../src/curriculum.js';
import catalog from '../src/data/ebs-catalog.js';
import rules from '../src/data/ebs-rules.js';

const ORIGIN = 'https://primary.ebs.co.kr';
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };
const NAME_MAX = 80;

export function courseUrl(courseId) {
  if (!/^\d{1,12}$/.test(String(courseId))) throw new Error(`강좌 번호가 아님: ${courseId}`);
  return `${ORIGIN}/course/view?courseId=${courseId}`;
}

function decode(text) {
  return text.replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/g, (m, name) => ENTITIES[name] ?? m)
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ').trim();
}

// 강좌 화면의 강의 고르는 칸에서 강의 이름을 차례대로 읽는다. EBS가 적은 그대로("01강 …") 둔다.
export function parseLectures(html) {
  const list = /<select[^>]*id="preList"[^>]*>([\s\S]*?)<\/select>/.exec(html);
  if (!list) return [];
  const names = [];
  for (const m of list[1].matchAll(/<option[^>]*>([\s\S]*?)<\/option>/g)) {
    const name = decode(m[1]).slice(0, NAME_MAX).trim();
    if (name) names.push(name);
  }
  return names;
}

export function parseTeacher(html) {
  const m = /선생님\s*:\s*([^◎"<>:]{1,20}?)\s*선생님/.exec(html);
  return m ? decode(m[1]) : '';
}

// 학년·방향·계절을 모두 돌려 보아, 제안에 나올 수 있는 강좌 번호를 모은다.
export function proposableCourseIds(courses, ruleSet) {
  const ids = new Set();
  for (const grade of [1, 2, 3, 4, 5, 6]) {
    for (const direction of ['review', 'preview']) {
      for (const month of [1, 8]) {
        const plan = proposeCurriculum({ grade, direction, month, weekdays: [1, 2, 3, 4, 5, 6, 7], perDay: 6, catalog: courses, rules: ruleSet });
        for (const course of plan.courses) ids.add(course.courseId);
      }
    }
  }
  return [...ids].sort();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function collect() {
  const ids = proposableCourseIds(catalog, rules);
  const out = {};
  for (const id of ids) {
    const res = await fetch(courseUrl(id), { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36', 'Accept-Language': 'ko' } });
    if (!res.ok) throw new Error(`강좌 ${id}: 응답 ${res.status}`);
    const html = await res.text();
    out[id] = { teacher: parseTeacher(html), names: parseLectures(html) };
    console.error(`${id}: 강의 ${out[id].names.length}개, 선생님 ${out[id].teacher || '(없음)'}`);
    await sleep(1000);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = await collect();
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const lines = Object.entries(data).map(([id, v]) => `  ${JSON.stringify(id)}: ${JSON.stringify(v)},`);
  process.stdout.write(`// EBS 초등 강좌별 강의 이름과 선생님. tools/collect-ebs-lectures.mjs 가 만든 파일이라 손으로 고치지 않는다.\n// 받은 날: ${today}\nexport default {\n${lines.join('\n')}\n};\n`);
}
