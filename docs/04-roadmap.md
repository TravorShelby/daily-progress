# 04 · 路线图与发布

> 进度以任务清单(team task list)为准,本文件给出里程碑与「发布」的真实含义。

## 里程碑(全部完成)

1. ✅ 脚手架 + 工程基建(Expo+RN+router、web 打包通过)
2. ✅ 设计文档(本 docs/)
3. ✅ 领域核心层:models / repository / scoring / streak / date + 单测 + CLI
4. ✅ AI 分析器层:ProgressAnalyzer + Heuristic + Claude
5. ✅ 今日记录屏:自由文字 → AI 提炼 → 保存
6. ✅ AI 引导式每日提问流程
7. ✅ 时间线/历史 + 可视化图表(热力图 / 趋势 / 分布)
8. ✅ 周/月回顾与成长报告
9. ✅ 设置页 + onboarding + 数据导出/导入
10. ✅ 每日提醒通知(含 Android channel)
11. ✅ 打磨:自绘图标/启动屏/暗色/空态/触感/可访问性
12. ✅ 发布准备:README + EAS + 上架清单 + **对抗式代码审查**(28 agents 工作流,确认并修复 22 项问题)

关键修复(来自审查):导入畸形数据曾会全局白屏崩溃 → 新增 `core/sanitize.ts` 在读/导入时清洗 +
聚合层防御,并有浏览器回归(`scripts/check-malformed.mjs`);Android 通知 channel;
记录/引导/提醒全链路错误处理与可恢复态;冷启动 ready 门避免空态闪现;导入 merge 取较新版本。

## 「可发布」的真实含义(重要)

**能完全自动做到**(本仓库交付):功能完整、数据持久化、AI 跑通(含离线兜底)、可视化、
文档与核心层测试齐全的 **release 级 App**;可在真机用 Expo Go 运行;`npx expo export -p web`
通过;EAS 配置就绪,一条命令即可云端出安装包。

**需要用户手动**(无法替你完成):
- 真正上架 App Store / Google Play 需要**你的付费开发者账号**(Apple $99/年、Google $25)、
  你的支付与商店审核。
- iOS 二进制需经 EAS 云构建(无需本地 Mac),但提交仍需你的 Apple 账号。
- 这部分会在 [发布清单](#发布清单) 里写成可照做的步骤。

## 发布门槛(Definition of Done)

- [x] `npm run typecheck`(RN + Node)/ `npm test`(56 用例)/ `npx expo export -p web` 全绿
- [x] 无 key 也能完整走通:记录→提炼→看见分数→时间线→回顾(已截图验证)
- [x] 有 key 时 Claude 路径(tool use + 缓存),失败自动回退且不阻断
- [x] 首次 onboarding、空态、加载态、错误态齐全
- [x] 暗色/浅色、可访问性标签、触感反馈
- [x] 数据导出/导入可用(含畸形数据清洗);每日提醒可设
- [x] 图标/启动屏/应用名到位
- [x] README + 上架清单 + 隐私说明
- [x] 对抗式代码审查工作流通过,确认问题已修复

## 发布清单(待第 12 步填充)
- EAS 项目初始化、`eas.json`(development/preview/production profiles)
- Android:`eas build -p android`、Play Console 步骤
- iOS:`eas build -p ios`、App Store Connect 步骤
- 隐私:本地优先、无账号、可选 BYOK key 仅存设备
