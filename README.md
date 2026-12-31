<p align="center">
  <img src="./assets/icon.png" alt="BigBBoy Agent Pulse UI logo" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Watch your notes form galaxies and follow AI activity in Graph view</strong> · <code>0.16.2</code> (R16)
</p>

<p align="center">
  <a href="./README.md"><strong>简体中文</strong></a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md">한국어</a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

[在 Obsidian 安装](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui) · [下载插件 ZIP](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-v0.16.2-R16-Plugin.zip) · [下载示例库](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-Demo-Vault-0.16.2.zip) · [更新说明](./release-notes-v0.16.2.md)

## Installation

BigBBoy Agent Pulse UI turns the links between your notes into moving galaxies in Obsidian’s Graph view. Follow an agent to see which notes it is reading or writing, then trace its answer back to the source.

1. In Obsidian **desktop 1.7.2 or later**, open **Settings → Community plugins → Browse**.
2. Search for **BigBBoy Agent Pulse UI**, click **Install**, then **Enable**. To update an existing copy, use **Check for updates**.

## Usage

Open **Graph view** and click **▶ Demo** to try simulated activity without an AI account. For all seven groups, open the [sample vault](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-Demo-Vault-0.16.2.zip) as a separate vault after extracting it, enable the plugin there and include orphans in the graph.

For live work, stop Demo and Shift-drag notes to the Codex eye or a connected Grok Bot. Review the selected content before sending it to the chosen service. A compatible account and setup are required for real tasks. Grok Bot credentials require SecretStorage on Obsidian 1.11.4 or later. [Read the full English guide](./README.en.md).

**黑曜脉冲 · 在关系图谱里看见 AI 正在读写哪篇笔记**

打开 Obsidian 的关系图谱，每篇笔记都是一颗星。相互关联的笔记聚成星系，没有链接的笔记像彗星一样穿行。点一下侧边头像，就能聚焦这个助手正在处理的资料。把几篇笔记拖给 Codex，还能从答案跳回原文，核对后把成果保存到库里。

![R16 深色图谱。彩色星系围绕中央黑洞，眼球和侧边 Bot 正在定位本轮工作的笔记](./assets/r16-galaxies.png)

*R16 插件在测试图谱中的渲染画面，使用 257 篇示例笔记、236 条链接和模拟工作事件。星系分布、保护圈和工作目标由当前库的数据、设置及事件决定。*

## 第一次打开，怎样看全星系

**只需 Obsidian 桌面版 1.7.2 或更新版本。** 图谱和演示在本地运行，无需 AI 账号、API Key 或开发工具。

1. **选一个库。** 可以直接使用自己的库。想同时看到各种星系，先下载[独立示例库](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-Demo-Vault-0.16.2.zip)，解压后用「打开本地仓库」选择 `Vault` 文件夹。它只有虚构读书会的 Markdown 笔记，无需合并进自己的库。
2. **在这个库里启用插件。** 打开「设置 → 第三方插件 → 浏览」，搜索 **BigBBoy Agent Pulse UI**，安装并启用。已经安装的用户可检查更新，确认版本为 `0.16.2`。
3. **打开全局关系图谱。** 清空筛选，显示孤立节点，点控制球中的四角取景框适配全图。示例库的完整关系可形成 **3 个旋臂星系、3 个多层星团、1 个单环和 14 颗孤岛彗星**。放大查看各层轨道和触达微光。
4. **点击 ▶ 演示。** 可见目标足够时，眼球每组观察 3–5 篇笔记，侧边 Bot 同时展示读写。点头像聚焦，再点工作卡上的准星跟拍。演示持续到手动停止或退出，不会发出模型任务。点 ■ 停止回到实况。

<details>
<summary>手动安装，或从本地同版本候选换到 R16</summary>

退出 Obsidian，解压[插件 ZIP](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.2/BigBBoy-v0.16.2-R16-Plugin.zip)，把 `main.js`、`manifest.json`、`styles.css` 直接放在目标库的 `.obsidian/plugins/bigbboy-agent-pulse-ui/` 内。更新时保留自己的 `data.json`。重新打开库并启用插件。

同一版本号的本地候选可能不会收到更新提示。可用[发行页](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.2)的 SHA-256 核对文件。GitHub 自动生成的 Source code 是开发源码，安装请选 Plugin.zip。

</details>

## 图上的光和线代表什么

| 画面 | 怎么读 |
| --- | --- |
| 不同颜色的主星和轨道 | 根据可见链接最多选出七颗主星。除主星外，1–12 篇组成单环，13–27 篇形成多层星团，28 篇起形成 6–9 条旋臂。原生分组色和悬停高亮优先。 |
| 彗星与闪电 | 孤岛各自漂移、变速，尾迹与运动方向相反。柔化连线开启时，闪电短暂照亮库中已有的关系。 |
| 眼球和淡色多边形 | 待机时在本地巡检，优先回看变化的笔记。采集时目光随目标移动，蓝色表示读入，红色表示写出。细直线围出的范围仅表示本组目标，不会写入双链。 |
| 侧边头像与脉冲 | 头像表示助手，连线指向有事件依据的目标。蓝色向内为读取，红色向外为写入，青绿色为复核，琥珀色为等待，红色分段为警示。波形反映活动，账户额度另见工作监控。 |
| 中央黑洞和保护圈 | 点击中央黑洞查看作战室。保护圈随保护规则出现，体检可标出断链、孤岛、陈旧笔记和冲突。 |

全局图谱保持前台，启用柔化连线时，第一次随机闪现通常在约 13–21 秒后出现。冻结、回放、后台或系统减少动态效果时会暂停部分动画。局部图谱只展示当前范围。宣传片中的黑洞吞噬转场、音乐卡点和片尾液化标志属于视频剪辑。

## 从一篇笔记到一份可追溯的答案

**Codex 眼球** · 在电脑上安装兼容的 Codex 并登录 ChatGPT。插件尝试发现本机运行时，通过官方 App Server 提交任务。桌面会话观察依赖可读取的本地日志。待机巡检由插件执行，不消耗模型额度。

1. 按住 **Shift** 把图谱节点拖到眼球，也可以框选多篇，或在编辑器选中一段文字后派单。
2. 在预览里核对目标、资料范围和要求。确认发送才会把这些内容交给模型服务。真实请求受账户用量和审批策略约束。
3. 点心电图打开「工作监控」，查看接单、执行、工具、审批与终态。计划、上下文和额度按来源提供的实际数据展示。查看「Codex 任务与结果」可核对原文引用，重新分析已变更的资料，或回到原线程继续讨论。
4. 预览后将成果保存成 Markdown 笔记，沿来源链接回到原文。图谱在新笔记出现时显示诞生动画。已有手写改动时，先核对内容再追加或撤销。

**Grok Bot 头像** · 在支持密钥存储的 Obsidian 桌面版 1.11.4 及以上，打开「工作监控 → 连接 Grok Bot」。复制例程指令，在官方客户端创建独立 Webhook 例程，再把 HTTPS 地址和 Bearer 密钥绑定到对应头像。保持同一台电脑在线、本机执行可用且插件事件服务正在监听。按住 Shift 拖到已绑定头像，核对预览并发送。HTTP 成功仅表示投递，接单、进度与结果以 Bot 实际回传为准。未绑定的头像可走手动复制和队列流程。

**其他助手** · 按需观察 Claude Code、Cursor Agent、Windsurf、Aider、Gemini CLI、OpenCode 和 GitHub Copilot CLI 等本地日志，也可以由外部助手上报事件。能看到的内容取决于实际日志、目录权限和上报字段。读取日志不会为这些助手开启自动派单。

## 常用操作

| 目标 | 操作 |
| --- | --- |
| 看一个助手正在做什么 | 点击头像聚焦，展开工作卡点击准星跟随，再点取消。拖动头像栏可切换停靠侧。 |
| 查刚才谁动了笔记 | 右键节点看触达轨迹，用回放查看接力和写冲突，支持 5 倍速。 |
| 整理笔记关系 | 从体检或知识巡检查看热力图、同名笔记和缺链建议。预览后再补链，可撤销。L1 自动修复默认关闭。 |
| 做展示 | 在图谱中按 `Shift + P` 进入纯净展演，按 `Esc` 恢复。工具条可以切换八种界面语言。 |

## 数据、连接与构建

- 布局、轨道和连线计算使用内嵌的 **Rust / WebAssembly**。Obsidian 负责图谱、文件、编辑器和界面。用户无需安装 Rust、Node.js、Python 或单独下载 Wasm。
- 插件默认观察当前库的写入以及可读的本机 Codex 会话。活动摘要、任务和结果可能保存在本机。分享库之前检查插件数据和导出的笔记。绑定 Grok 时地址和密钥使用 Obsidian 密钥存储。真实派单可能消耗对应服务额度。
- 本机事件接口默认位于 `127.0.0.1:18923`，令牌初始为空。建议在共享电脑上配置令牌并用 `X-Pulse-Token` 请求头传入。不要将端口暴露到公网。可用 `GET /health` 检查监听，`POST /event` 或 `POST /events/batch` 上报活动，`GET /stream` 订阅事件，也可配置 `jsonlPath` 跟读本地事件文件。
- [Rust 内核及构建步骤](./rust/README.md) · [第三方声明](./rust/THIRD_PARTY_NOTICES.txt) · [反馈问题](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/issues)

© 2026 orchidboy92jerry · BigBBoy。个人非商业用途免费，保留所有权利。商用、再分发及衍生作品需事先获得书面许可。详见 [LICENSE](./LICENSE)。
