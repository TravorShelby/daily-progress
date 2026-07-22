# 05 · 发布指南

> 「可发布」的真实含义见 [04-roadmap.md](./04-roadmap.md#可发布的真实含义重要)。
> 本仓库已把上架前的一切做好;下面是**需要你用自己账号手动完成**的步骤。

## 0. 前置(一次性)

- 安装 EAS CLI:`npm i -g eas-cli`,然后 `eas login`(用你的 Expo 账号,免费注册)。
- 在项目根运行 `eas init`,把生成的 `projectId` 写入 `app.json` 的 `expo.extra.eas.projectId`
  (EAS 会自动写)。
- 确认 `app.json` 里 `ios.bundleIdentifier` 与 `android.package`(当前均为
  `com.dailyprogress.app`,如需改成你自己的反域名,在此修改)。

## 1. 真机预览(最快看到成品)

无需任何商店账号,先在自己手机上跑起来:

- **Expo Go**:`npm start`,手机装 Expo Go 扫码即可(本地通知、AI、存储均可用)。
- **真安装包(Android)**:`eas build -p android --profile preview` → 云端出 `.apk`,
  下载安装到安卓机。

## 2. 出商店构建包

```bash
eas build -p android --profile production   # Android App Bundle(.aab)
eas build -p ios --profile production       # iOS(云端构建,无需本地 Mac)
```

iOS 首次会引导你登录 Apple 账号、创建/选择证书与 Provisioning Profile(EAS 全程托管)。

## 3. 提交到商店(需你的开发者账号)

### Google Play(一次性 \$25)
1. 注册 [Google Play Console](https://play.google.com/console)。
2. 创建应用「每日进步」,填写商店信息、隐私政策链接、内容分级。
3. `eas submit -p android --profile production`(或手动上传 `.aab`)。
4. 提交审核(通常数小时到一两天)。

### App Store(\$99/年)
1. 注册 [Apple Developer Program](https://developer.apple.com/programs/)。
2. 在 App Store Connect 创建 App、填写元数据与隐私问卷。
3. `eas submit -p ios --profile production`(或用 Transporter 上传)。
4. 提交审核(通常 1–3 天)。

## 4. 商店素材清单(需准备)

- [ ] 应用名:每日进步 / Daily Progress
- [ ] 简介(一句话)+ 详细描述(可用 README 开头的文案)
- [ ] 截图:用 `docs/shots/` 里的成品图(各商店有尺寸要求,必要时套机型边框)
- [ ] 图标:`assets/images/icon.png`(已生成 1024×1024)
- [ ] 隐私政策页面(本地优先、不收集数据、可选 BYOK key 仅存本地)——可用一页静态站点托管
- [ ] 内容分级问卷、目标年龄

## 5. 隐私要点(填问卷用)

- 不收集任何个人数据,不需要账号,记录仅存设备本地。
- 可选的 Claude API Key 由用户自行提供,存于设备安全存储,仅用于直接请求 Anthropic API;
  App 本身无服务器、不回传。
- 若日后想内置共享 Key 给所有用户:**绝不能**把密钥打进客户端,需自建轻代理转发(见
  [03-ai-design.md](./03-ai-design.md#安全说明发布相关))。

## 6. 发布前自检

```bash
npm run typecheck && npm test && npx expo export -p web
```
全绿即可。再过一遍 [04-roadmap.md 的 Definition of Done](./04-roadmap.md#发布门槛definition-of-done)。
