# 每日进步 · 文档(Documentation Book)

> 文档即一本书:越上层越概要,概要引用细节。这是根目录,顺着读即可。

「每日进步」是一个**本地优先**的手机 App(React Native + Expo),核心理念:
**大多数人不是没有进步,而是看不见自己的进步。** App 用一句话的低摩擦记录 +
AI「进步发现助手」,帮普通人每天**看见、量化、可视化**自己的微小进步,把
「浑浑噩噩」变成可感知的成长复利(1.01³⁶⁵ ≈ 37.8)。

## 目录

| 文档 | 内容 | 何时读 |
|---|---|---|
| [01-architecture.md](./01-architecture.md) | 分层架构、目录结构、为什么核心层与 UI 解耦 | 想了解整体结构 |
| [02-data-model.md](./02-data-model.md) | 实体定义(Entry / ProgressPoint / Category…)、存储布局、计分与连续天数算法 | 改数据/存储/算法前 |
| [03-ai-design.md](./03-ai-design.md) | `ProgressAnalyzer` 接口、Claude 与离线兜底两种实现、Prompt 与结构化输出设计 | 改 AI 行为前 |
| [04-roadmap.md](./04-roadmap.md) | 里程碑、当前进度、发布门槛与「发布」的真实含义 | 想知道做到哪了 |
| [05-release.md](./05-release.md) | 发布 / 上架清单与门槛 | 准备上架前 |
| [06-membership-strategy.md](./06-membership-strategy.md) | 会员制定位、目标付费人群、免费/付费墙、定价档位、用成长 Wiki 对抗流失 | 做功能取舍 / 定价前 |
| [07-coach-agent.md](./07-coach-agent.md) | 进步教练 Agent:工具循环、文件地图、三根注入缝、CLI 自测 | 改 agent / 换模型前 |

## 关键约束(贴合全局工作规则)

- **核心层纯 TS、零 RN/Expo 依赖、相对引用** → 能在 Node 24 里直接 `npm test` / `npm run cli`,
  AI 可独立调试。详见 [01-architecture.md](./01-architecture.md#可-cli-化与可测试)。
- **AI 接口化 + 离线兜底** → 没有 API key 也能完整使用,有 key 则增强。详见
  [03-ai-design.md](./03-ai-design.md)。
- **本地优先** → 数据只在设备上(AsyncStorage),key 存 SecureStore,可导出 JSON 备份。

## 常用命令

```bash
npm run web         # 浏览器里跑(开发主回路,Windows 上无需模拟器)
npm run typecheck   # tsc --noEmit
npm test            # 核心层单测(node:test + tsx)
npm run cli -- ...  # 命令行调用核心层 / AI,便于调试
npx expo export -p web   # 全量打包验证(CI 式检查)
```
