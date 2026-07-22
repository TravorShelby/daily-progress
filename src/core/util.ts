/** 小工具:纯函数,可单测。 */

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** 稳定字符串哈希(FNV-1a 变体),用于「按日期确定性选择」鼓励语/问题。 */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 用 seed 从数组里确定性取一个元素。 */
export function pickDeterministic<T>(arr: readonly T[], seed: string): T {
  if (arr.length === 0) throw new Error('pickDeterministic: empty array');
  return arr[hashString(seed) % arr.length];
}

/** 用 seed 确定性取 n 个不重复元素(数量不足时取全部)。 */
export function sampleDeterministic<T>(arr: readonly T[], n: number, seed: string): T[] {
  const pool = [...arr];
  const out: T[] = [];
  let h = hashString(seed);
  while (out.length < n && pool.length > 0) {
    h = Math.imul(h ^ out.length, 0x01000193) >>> 0;
    const idx = h % pool.length;
    out.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return out;
}
