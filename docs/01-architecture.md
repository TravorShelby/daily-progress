# 01 · 架构

> 上层概览见 [docs/README.md](./README.md)。数据细节见 [02-data-model.md](./02-data-model.md),
> AI 细节见 [03-ai-design.md](./03-ai-design.md)。

## 分层

```
┌─────────────────────────────────────────────┐
│  UI 层  (src/app/**, src/components/**)        │  ← 薄。只负责展示与交互
│  expo-router 路由 + 屏幕 + 组件                  │
├─────────────────────────────────────────────┤
│  服务/装配层 (src/services/**)                  │  ← 把核心层接到 RN 世界
│  AsyncStorage 仓储、SecureStore key、通知、导出     │
├─────────────────────────────────────────────┤
│  领域核心层 (src/core/**)  纯 TS,零 RN 依赖       │  ← 全部业务逻辑都在这
│  models / repository(接口) / analyzer / scoring  │
│  / streak / review / 内存&文件仓储(测试用)         │
└─────────────────────────────────────────────┘
```

**依赖方向只能向下**:`core` 不许 import 任何 `react-native` / `expo-*` / `@/services`。
UI 通过 `services` 拿到注入了真实存储的核心对象。

## 目录结构

```
src/
  app/                      # expo-router 文件路由
    _layout.tsx             # 根 Stack + 主题/Provider
    (tabs)/
      _layout.tsx           # 底部 4 Tab:今天/时间线/回顾/我的
      index.tsx             # 今天(记录主屏)
      timeline.tsx          # 时间线/历史
      review.tsx            # 回顾/成长报告
      settings.tsx          # 我的/设置
    entry/[id].tsx          # 记录详情/编辑(后续)
    guided.tsx              # AI 引导式提问(modal,后续)
    onboarding.tsx          # 首次引导(后续)
  components/               # 通用 UI:Screen / ThemedText / ThemedView / 图表…
  constants/theme.ts        # 颜色/字体/间距/圆角(含 Brand 成长绿)
  hooks/                    # useTheme / useColorScheme / 数据 hooks
  core/                     # ★ 纯 TS 领域核心(见下)
    models.ts               # 实体类型 + 常量(Category 等)
    repository.ts           # Repository 接口 + InMemory 实现
    analyzer.ts             # ProgressAnalyzer 接口 + 类型
    heuristic-analyzer.ts   # 离线兜底实现
    claude-analyzer.ts      # Claude API 实现(用全局 fetch)
    scoring.ts              # 进步分(确定性)
    streak.ts               # 连续天数
    review.ts               # 周/月回顾聚合
    date.ts                 # 纯函数日期工具(本地 YYYY-MM-DD)
    *.test.ts               # node:test 单测
  services/                 # RN 装配:async-storage-repo / secure-key / notifications / export
  types/declarations.d.ts
scripts/cli.ts              # 命令行入口,调用 core(AI/计分/兜底)便于调试
docs/                       # 本文档书
```

## 可 CLI 化与可测试

核心层不碰 RN,所以能在 **Node 24** 原生跑(Node 24 自带 `fetch` 和 `node:test`):

- `npm test` → `node --import tsx --test "src/core/**/*.test.ts"`,无需 jest/babel。
- `npm run cli -- analyze "今天读完了一章书,还去跑了步"` → 走 HeuristicAnalyzer(或带
  `ANTHROPIC_API_KEY` 时走 ClaudeAnalyzer),打印提炼出的进步点、分数、鼓励语。

这让 AI 能脱离模拟器、在终端里独立验证业务逻辑——这是「上线即报错、快速迭代」的反馈回路基础。
为保证 tsx/Node 解析无碍,**core 内部一律用相对路径引用**(不用 `@/` 别名)。

## UI 如何拿到数据

`services/repo.ts` 创建 `AsyncStorageRepository` 注入核心;`hooks/use-entries.ts` 等
hook 暴露给屏幕。屏幕不直接 import core 的存储实现,只用 hook / service。

## 跨平台(web + native)

- 存储用 `@react-native-async-storage/async-storage`(web 走 localStorage,native 走原生)。
- 图表用 `react-native-svg` 自绘(web 与 native 都渲染),不依赖 Skia,避免 web 兼容问题。
- 开发主回路在 **web 目标**:`npm run web`,在浏览器里看效果、截图验证。真机用 Expo Go 扫码。
