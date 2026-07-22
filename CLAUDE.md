# CLAUDE.md · 每日进步(项目级)

> 项目级规则优先于全局 `~/.claude/CLAUDE.md`。先读 [docs/README.md](./docs/README.md)。
> Expo 是 SDK **56**;写代码前如不确定 API,查 https://docs.expo.dev/versions/v56.0.0/ 。

## 这是什么

本地优先的「每日进步记录」手机 App。React Native + Expo (SDK 56) + TypeScript。
核心理念与设计见 `docs/`。

## 架构铁律

- **领域逻辑全在 `src/core/`,纯 TS、零 RN/Expo 依赖、内部用相对引用**。能在 Node 24 跑测试与 CLI。
- UI(`src/app`, `src/components`)只展示;经 `src/services` 拿到注入存储的核心对象。
- AI 接口化(`core/analyzer.ts`)+ 离线兜底(`HeuristicAnalyzer`):**无 key 也完整可用**。
- 跨平台:存储用 AsyncStorage,图表用 react-native-svg(web+native 都渲染)。

## 命令

```bash
npm run web         # 开发主回路:浏览器跑(Windows 无需模拟器)
npm run typecheck   # tsc --noEmit
npm test            # 核心层 node:test 单测
npm run cli -- analyze "今天读完一章书"   # 终端调用核心层/AI
npx expo export -p web                    # 全量打包验证
```

## 验证习惯(每次改完)

1. `npm run typecheck` 2. `npm test` 3. 必要时 `npx expo export -p web`。
   UI 改动:跑 web 截图看效果(`scripts/shoot.mjs`,见 README)。

## 约定

- 文案中文;语气温暖不浮夸(尤其 AI 鼓励语)。
- 颜色/间距走 `src/constants/theme.ts`,别硬编码。
- 改数据结构先更新 `docs/02-data-model.md`,再改 `core/models.ts`。
