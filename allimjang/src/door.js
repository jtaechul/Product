// EBS 문 확인의 서버 쪽: 이 기기가 접속 주소를 숨기고 있는지 알려 주고, 화면이 확인한 결과를 횟수로만 남긴다(화면 쪽은 public/door.js).
import { json, readJson } from './http.js';
import { deviceLabel } from './auth.js';
import { kstDate } from './dates.js';
import { badInput } from './rules.js';

// 아이폰의 "iCloud 비공개 릴레이"는 사이트에 접속 주소를 숨기려고 다른 회사의 망을 거쳐 나간다. 여러 사람이 주소 하나를 함께 쓰게 되어
// EBS가 그 주소를 막을 때가 있다(하얀 화면에 Forbidden). 애플이 공개한 주소 목록(mask-api.icloud.com/egress-ip-ranges.csv)의
// 통신망 번호는 아래 넷이다(2026-12-26 확인): Cloudflare 13335, Akamai 20940·36183, Fastly 54113.
const RELAY_NETWORKS = new Set([13335, 20940, 36183, 54113]);
const APPLE = /iPhone|iPad|Macintosh/; // 아이패드의 사파리는 자기를 맥이라고 적는다

const agentOf = (request) => request.headers.get('User-Agent') || '';
export const hidesAddress = (request) => APPLE.test(agentOf(request)) && RELAY_NETWORKS.has(request.cf ? request.cf.asn : undefined);

// open·shut·unknown 은 확인한 답, forced 는 안내를 보고도 그냥 열어 본 것, reported 는 "하얀 화면에 영어만 나와요"를 누른 것.
const RESULTS = ['open', 'shut', 'unknown', 'forced', 'reported'];
const KEEP_DAYS = 30;

// 막힘이 어떤 기기에서 얼마나 생기는지 나중에 확인하려고 횟수만 센다. 누구의 것인지는 남기지 않는다.
export async function countDoor(request, env, now) {
  const { result } = await readJson(request);
  if (!RESULTS.includes(result)) return badInput('정해진 결과가 아니에요');
  await env.DB.prepare(
    `INSERT INTO ebs_door (date, hidden, device, result, n) VALUES (?, ?, ?, ?, 1)
     ON CONFLICT (date, hidden, device, result) DO UPDATE SET n = n + 1`,
  ).bind(kstDate(now), hidesAddress(request) ? 1 : 0, deviceLabel(agentOf(request)), result).run();
  return json({ ok: true });
}

export const oldDoors = (env, now) => env.DB.prepare('DELETE FROM ebs_door WHERE date < ?').bind(kstDate(new Date(now.getTime() - KEEP_DAYS * 86400000)));
