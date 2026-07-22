# 每日进步 · Daily Progress

> **源码公开(非商用 · CC BY-NC 4.0)**、本地优先的 AI 日记 **agent**(React Native + Expo)。一个关于"如何把 AI 功能做可靠"的工程案例:**LLM 只判断意义,每一个分数、统计、连续天数都由确定性、带测试的代码计算。**

## 为什么这个 repo 值得看(工程视角)

- 🤖 **一个真 agent,不是套壳聊天**:`src/core/coach-agent.ts` 是一个工具调用循环,模型自主决定何时 `saveProgress` / `queryRecords` / 整理主题,写操作乐观执行 + 事后撤销。
- 🧭 **可靠性宪法「AI 判语义,代码守事实」**:进步分、连续天数、主题统计全部由确定性代码计算;AI 的语义判断一旦做出即"落库固定",保证统计不随重算漂移。多数 AI 日记让模型直接编数字——这里刻意相反。
- 🔌 **供应商中立**:Claude(tool_use)/ DeepSeek·OpenAI 兼容(function calling)/ 自定义;**无 API key 也能完整使用**(确定性离线兜底),AI 调用失败自动回退、绝不阻断记录。
- 🧪 **从核心向外可测**:零依赖纯 TS 核心 + 依赖注入(模型 / 存储 / 时间皆注入)→ AI 行为能在 Node / CLI 里独立跑;**50+ 单测**,`typecheck` / `test` / `web export` 全绿。
- 🛡️ **上线级加固**:跑过一轮对抗式代码审查,修复 22 项问题(含畸形数据导入白屏崩溃 → 新增 `sanitize.ts` + 回归)。

**设计取舍**:这方向最成熟的开源项目是 [Memex](https://github.com/memex-lab/memex)(Flutter 的多-agent PKM 平台)。我刻意走了不同的路——**只做一个可靠、可测、讲得清的闭环,而不是铺一个平台**。完整设计见 [`docs/`](docs/)。

---

> 每天进步一点点,攒起来就是了不起的改变。
> 大多数人不是没有进步,而是**看不见**自己的进步。

一个**本地优先**的手机 App(React Native + Expo):用一句话的低摩擦记录 + AI「进步发现助手」,
帮普通人每天**看见、量化、可视化**自己的微小进步,获得成就感,并被反向激励持续向前。

<p>
  <img src="docs/shots/today-preview.png" width="220" alt="今日记录与 AI 提炼" />
  <img src="docs/shots/timeline-data.png" width="220" alt="进步热力图与分布" />
  <img src="docs/shots/review-data.png" width="220" alt="成长回顾报告" />
</p>

## 特性

- 📝 **一句话记录**:写下今天做了什么,AI 自动提炼成可衡量的「进步点」并分类、打标签。
- ⭐ **进步分**:确定性、可解释的打分,首点即给正反馈,鼓励多样性。
- 🌱 **AI 进步发现助手**:不知道写什么?用几个温和的问题引导你回想今天的小进步。
- 🔥 **连续天数 + 热力图**:GitHub 式贡献图,直观看见「每天都有进步」。
- 📈 **周/月成长回顾**:AI 生成温暖、具体的回顾,让你看见「自己已经走了多远」。
- 🔌 **离线兜底**:**没有 API Key 也能完整使用**;填入 Claude Key 后由 AI 增强。
- 🔒 **本地优先**:数据只在你的设备上,无需账号;可导出 JSON 备份。
- 🌗 暗色模式、每日提醒、中文体验。

## 架构一览

```
src/core/      纯 TS 领域核心(零 RN 依赖,可在 Node 里跑测试与 CLI)
src/services/  RN 装配(AsyncStorage / SecureStore / 通知 / 导出)
src/store/     React 数据上下文
src/app/       expo-router 屏幕(今天 / 时间线 / 回顾 / 我的 + 引导 + 某天详情)
src/components/ UI 组件与图表(react-native-svg)
docs/          设计文档(架构 / 数据模型 / AI / 路线图)
```

完整设计见 [docs/README.md](docs/README.md)。核心层与 UI 解耦,AI 行为可在终端独立调试。

## 开发

```bash
npm install
npm run web         # 浏览器里跑(Windows 无需模拟器);真机用 Expo Go 扫码:npm start
npm run typecheck   # tsc(RN + Node 两套配置)
npm test            # 核心层单测(node:test,55+ 用例)
npm run cli -- analyze "今天读完一章书,还去跑了步"   # 终端调用核心层/AI
```

设 `ANTHROPIC_API_KEY` 环境变量后,`npm run cli -- analyze` 会走真实 Claude;App 内则在「我的 →
AI 助手」粘贴 Key。

## 构建与发布

见 [docs/05-release.md](docs/05-release.md)。简述:

```bash
npm i -g eas-cli && eas login
eas build -p android --profile preview     # 出 APK 真机安装
eas build -p android --profile production   # Play Store 包
eas build -p ios --profile production       # App Store 包(云端构建,无需 Mac)
```

> ⚠️ 真正「上架」需要你的**付费开发者账号**(Apple \$99/年、Google \$25)与商店审核——这部分需手动完成,
> 清单见发布文档。本仓库已把上架前的一切准备就绪。

## 隐私

本地优先:所有记录只存在设备本地(AsyncStorage),不上传、不需要账号。可选的 Claude API Key 存于设备安全存储
(iOS Keychain / Android Keystore),仅用于直接调用 Anthropic API。
