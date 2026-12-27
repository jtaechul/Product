// 씨앗 글자에서 늘 같은 차례의 수를 만드는 난수. 같은 퀴즈를 다시 열어도 문제가 바뀌지 않게 쓴다.
export function rngOf(seed) {
  let a = 2166136261;
  for (const ch of String(seed)) a = Math.imul(a ^ ch.codePointAt(0), 16777619) >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1)); // min~max(둘 다 포함)
  const pick = (list) => {
    if (list.length === 0) throw new Error('고를 것이 없다'); // 조건에 맞는 수가 없으면 이상한 문제를 만들지 말고 멈춘다
    return list[int(0, list.length - 1)];
  };
  const shuffle = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) { const j = int(0, i); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  return { int, pick, shuffle };
}
