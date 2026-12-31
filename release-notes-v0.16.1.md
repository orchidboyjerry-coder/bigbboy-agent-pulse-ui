# BigBBoy Agent Pulse UI 0.16.1 · R16

[下载插件 / Plugin ZIP](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.1/BigBBoy-v0.16.1-R16-Plugin.zip) · [示例库 / Demo vault](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.1/BigBBoy-Demo-Vault-0.16.1.zip) · [中文指南](./README.md) · [English guide](./README.en.md)

## 在图谱里看见 AI 的工作

打开全局关系图谱，点 **▶ 演示**。眼球会逐个看向本轮目标，侧边头像会连向正在处理的笔记。点击头像可聚焦工作区域。演示使用模拟事件，不会调用模型。

要一次看全星系，解压示例库，在 Obsidian 桌面版中单独打开 `Vault` 文件夹，在这个库内启用插件。清空图谱筛选，显示孤立节点并适配全图。257 篇虚构笔记与 236 条链接可形成三个旋臂星系、三个多层星团、一个单环和十四颗彗星。自己的库会根据实际链接生成布局。

停止演示后，可按住 Shift 拖动笔记到 Codex 眼球或已连接的 Grok Bot，预览要发出的资料并确认。真实任务需要相应的账号、客户端和连接设置。

## 0.16.1 兼容性更新

- 保留 Obsidian 桌面版 1.7.2 的最低要求。仅在 1.8.7 及以上调用新版库内本地存储接口。连接 Grok Bot 需要 1.11.4 及以上的密钥存储支持。
- Rust 内核内嵌在 `main.js` 中。发布构建检查内核与源码的摘要，开发者可按[构建说明](./rust/README.md)从 Rust 源码复核。使用插件无需安装开发工具。
- 手动升级时，退出 Obsidian，把插件压缩包内的三个文件放入目标库的 `.obsidian/plugins/bigbboy-agent-pulse-ui/`，保留原有的 `data.json`。

## English

Open the extracted sample **Vault** as a separate vault in Obsidian desktop. Enable the plugin there, open the global Graph view, clear filters, show orphans, fit the graph and select **Demo**. Watch the eye and Bot avatars follow simulated activity across seven groups and fourteen comets. Demo needs no AI account. Stop it before sending real work to a configured service. Review the selected notes before sending.

This patch keeps desktop 1.7.2 support, checks for vault-local storage on 1.8.7 and later, and requires SecretStorage on 1.11.4 or later for Grok Bot setup. The Rust kernel ships inside the plugin. Manual updates only replace the three files in the plugin ZIP. Keep your existing `data.json`.

## SHA-256

```text
750cb933db1311c404d877f2859b8bb0a728b6b1da3a851e9502372520b41d3d  BigBBoy-Demo-Vault-0.16.1.zip
6e07af7f62e23be86f2caa23457540fe7cc6f86cd6a67e322bc9534841841283  BigBBoy-v0.16.1-R16-Plugin.zip
9abd040efd10f15b33cfc813ed14b11d77d65f210638f42736d5592a78820b2d  main.js
83459dfbb94e918a4ca0771529cbdacb5fe3a4ba8fe808628dfcabbd6b62624d  manifest.json
ddb71e4eb65c6c0e10dd139c5684817d5667d400ae8b366cb3328897f483b1ef  styles.css
```
