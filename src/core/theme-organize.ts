/**
 * 主题「整理」操作(教练 renameTheme / mergeThemes 工具的核心)。纯 TS、确定性、`now` 注入。
 *
 * 铁律落点:整理**只重排派生主题**(改 canonicalName / 折 aliases),**绝不动任何记录(entries)**;
 * 改完一律走 `syncThemes` 全量重算,保证统计不漂移、稳定 id 保留、tag 路由跟到新归属。
 * 撤销由调用方用「操作前主题快照」还原(合并不可逆,快照是唯一正确撤销)。
 */
import type { Entry, Theme } from './models';
import { canonicalizeTag, normalizeTag, syncThemes } from './themes';

export type OrganizeResult = { ok: boolean; themes: Theme[]; message: string };

/** 按可读名字找主题:先精确配规范名,再配别名,再同义词表兜底;找不到返回 null。 */
export function findThemeByName(themes: Theme[], name: string): Theme | null {
  const n = normalizeTag(name);
  if (!n) return null;
  const exact = themes.find((t) => t.canonicalName === n);
  if (exact) return exact;
  const byAlias = themes.find((t) => t.aliases.some((a) => normalizeTag(a) === n));
  if (byAlias) return byAlias;
  const canon = canonicalizeTag(n);
  return themes.find((t) => t.canonicalName === canon) ?? null;
}

/**
 * 给一个主题改名。撞到**另一个**已有主题名 → 拒绝(引导改用合并)。
 * 成功:改 canonicalName、把新名并入 aliases、source='manual',再 syncThemes 重算(id 稳定、旧 tag 归新名)。
 */
export function renameTheme(
  entries: Entry[],
  themes: Theme[],
  targetId: string,
  newName: string,
  now: string,
): OrganizeResult {
  const target = themes.find((t) => t.id === targetId);
  if (!target) return { ok: false, themes, message: '没找到要改名的主题' };
  const to = normalizeTag(newName);
  if (!to) return { ok: false, themes, message: '新名字不能为空' };
  if (to === target.canonicalName) return { ok: false, themes, message: '新名字和现在一样' };

  const clash = themes.find((t) => t.id !== targetId && t.canonicalName === to);
  if (clash) {
    return { ok: false, themes, message: `已经有「${to}」这个主题了,要不要把它们合并?` };
  }

  const seed = themes.map((t) =>
    t.id === targetId
      ? {
          ...t,
          canonicalName: to,
          aliases: [...new Set([...t.aliases, to])].sort(),
          source: 'manual' as const,
        }
      : t,
  );
  const next = syncThemes(entries, seed, now);
  return { ok: true, themes: next, message: `已把「${target.canonicalName}」改名为「${to}」` };
}

/**
 * 把 from 主题并入 into 主题(同义/重复时)。把 from 的别名折进 into,丢弃 from,再 syncThemes 重算
 * (from 的旧 tag 归到 into,统计自动合并)。
 */
export function mergeThemes(
  entries: Entry[],
  themes: Theme[],
  fromId: string,
  intoId: string,
  now: string,
): OrganizeResult {
  if (fromId === intoId) return { ok: false, themes, message: '不能把主题并入它自己' };
  const from = themes.find((t) => t.id === fromId);
  const into = themes.find((t) => t.id === intoId);
  if (!from || !into) return { ok: false, themes, message: '要合并的主题没找到' };

  const seed = themes
    .filter((t) => t.id !== fromId) // 丢弃 from
    .map((t) =>
      t.id === intoId
        ? {
            ...t,
            aliases: [...new Set([...t.aliases, ...from.aliases])].sort(),
            source: 'manual' as const,
          }
        : t,
    );
  const next = syncThemes(entries, seed, now);
  return { ok: true, themes: next, message: `已把「${from.canonicalName}」并入「${into.canonicalName}」` };
}
