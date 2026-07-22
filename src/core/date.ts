/**
 * 本地日期工具。一律以「本地 YYYY-MM-DD」为日键(dateKey),避免 UTC/时区错位。
 * 纯函数,可单测。差值计算把本地 Y/M/D 投到 UTC 整数天,绕开 DST。
 */

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: string): boolean {
  return KEY_RE.test(value);
}

/** Date → 本地 YYYY-MM-DD。 */
export function dateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DD → 本地零点 Date。 */
export function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 把日键投到「自纪元的整数天」(用 UTC 做无 DST 的整数运算)。 */
function keyToDayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function dayNumberToKey(dayNum: number): string {
  const d = new Date(dayNum * 86_400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** a - b,单位「天」(a 晚于 b 为正)。 */
export function diffDays(aKey: string, bKey: string): number {
  return keyToDayNumber(aKey) - keyToDayNumber(bKey);
}

export function addDays(key: string, n: number): string {
  return dayNumberToKey(keyToDayNumber(key) + n);
}

export function isBefore(aKey: string, bKey: string): boolean {
  return aKey < bKey; // 零填充 → 字典序即时间序
}

/** 周一为一周起点;返回该周周一的日键。 */
export function startOfWeek(key: string, weekStartsOn = 1): string {
  const dow = parseKey(key).getDay(); // 0=周日..6=周六
  const delta = (dow - weekStartsOn + 7) % 7;
  return addDays(key, -delta);
}

/** 该月第一天的日键。 */
export function startOfMonth(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

const WEEKDAYS_CN = ['日', '一', '二', '三', '四', '五', '六'];

/**
 * 人类可读的当前时间(本地),供注入 AI 语境理解相对时间。如 "2026-07-04(周五)15:30"。
 * 与 dateKey 同风格:接收 Date(默认 now,由调用方即 CLI/App 提供),纯格式化、给定 Date 即确定。
 */
export function describeNow(d: Date = new Date()): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dateKey(d)}(周${WEEKDAYS_CN[d.getDay()]})${hh}:${mm}`;
}

/** [startKey, endKey] 闭区间内所有日键(升序)。 */
export function eachDay(startKey: string, endKey: string): string[] {
  const out: string[] = [];
  const n = diffDays(endKey, startKey);
  for (let i = 0; i <= n; i++) out.push(addDays(startKey, i));
  return out;
}
