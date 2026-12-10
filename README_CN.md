<div align="center">
  <img src="web/icon.png" alt="Jo" width="120" />
  <h1>Jo</h1>
  <p>关掉窗口也不断的 AI 终端，Mac 和手机看同一批 Claude / Codex 会话</p>
  <p><a href="README.md">English</a> · 中文</p>
  <p>
    <a href="docs/usage.md">完整用法</a> ·
    <a href="docs/design.md">设计取舍</a> ·
    <a href="docs/mobile.md">手机端</a> ·
    <a href="docs/persona.md">配合 Persona</a>
  </p>
  <img src="https://img.shields.io/badge/platform-macOS-1A1A1A?style=flat-square" alt="macOS">
  <img src="https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square" alt="Node 22+">
  <a href="https://github.com/herdrdev/herdr-core"><img src="https://img.shields.io/badge/runtime-herdr--core-287A3D?style=flat-square" alt="herdr-core"></a>
  <img src="https://img.shields.io/badge/agents-Claude%20%C2%B7%20Codex%20%C2%B7%20agy%20%C2%B7%20TRAE%20%C2%B7%20%E8%B1%86%E5%8C%85-D97757?style=flat-square" alt="Claude · Codex · agy · TRAE · 豆包">
</div>

## 缘起

Jo 是我自用的 AI 终端，Mac App 和命令都叫 Jo（`jo`）。界面参照 Otty：左边是按项目分组的会话列表，右边一个终端，靠命令行和快捷键操作，没有别的面板；配色是 Jo 自己的浅色主题 Jo Light。

直接用 Otty 有两个问题：终端跟着窗口走，不持久；手机上也用不了。Orca 这类 Agent 工作台又太重，很多能力用不上。所以 Jo 把终端交给 [herdr-core](https://github.com/herdrdev/herdr-core)（`hc`）持有，自己只做一个很薄的服务、一套页面和一个 WKWebView 外壳。

## 特性

- **关窗不断**：所有程序都跑在 herdr-core 里。关掉窗口、重启 Jo，程序照常跑；重启电脑后，终端在原目录回来，Claude / Codex / agy / TRAE / 豆包的对话自动接上
- **Mac 和手机同一批会话**：手机浏览器打开就是同一个列表、同一批终端，经 Tailscale 或局域网 HTTPS 访问，扫码配对；加到主屏幕就是一个 App。Agent 问你的选项变成按钮，在列表里或会话里点一下就答；还有输入框（中文输入法直接用）和常用键
- **一眼看清每个 Agent**：标题后带 Claude / Codex / agy / TRAE / 豆包的图标；行尾标出正在跑、等你、出错、没看时跑完、重启后可恢复和排队条数，看一眼就算已读，所有设备同步
- **等你的不会漏**：`⌘⇧U` 跳到等你的会话；收件箱列出每个会话在做什么；离开电脑时，有 Agent 等你或跑完了，发一张飞书卡片叫你回来
- **消息排队**：`⌘⇧M` 排一句话，Agent 这一轮结束后自动发出，一次一条，重启不丢
- **关掉也能找回**：`⇧⌘T` 重开刚关的，回到原目录和原位置，Agent 接上原对话；`⌘Y` 找回 30 天内关掉的会话，顺带搜本机其他 Claude / Codex 对话
- **长输入好改**：`⌃G` 把 Claude 输入框里的整段话放进大编辑框，能滚动、用鼠标改、接着语音输入，还能点开 `[Image #N]` 看原图；`EDITOR` 也设成了 `jo edit`，`git commit` 一样在这里写
- **跑着不睡**：有会话在运行时挡住 Mac 的空闲休眠，全部停下 30 秒后放开
- **hook 可装可卸**：状态优先用 Jo 自己的 hook 上报，条目都带 `#jo-hook` 标记，`jo hooks off` 只删这些，Otty 的和你自己的都不动；不装也能用，退回读终端本来就有的信号
- **轻，不另起协议**：一个 Node 服务、8 个 npm 依赖，页面直接用 xterm.js，没有构建步骤；Jo 的终端就是普通的 herdr-core 终端，`hc` 和 Persona 都能直接看到、驱动

## 快速上手

需要 macOS。一条命令装好并打开：

```sh
git clone https://github.com/morafully/jo.git ~/Projects/jo && ~/Projects/jo/install.sh
```

也可以在仓库页面点 Code › Download ZIP，解压后在文件夹里运行 `sh install.sh`。

`install.sh` 会先检查 Xcode 命令行工具和 Node 22+（没有 Node、装了 Homebrew 时自动装上），没有 herdr-core 就装上，然后装依赖、执行 `jo install`（后台服务登录自启、`~/Applications/Jo.app`、`jo` 命令、Agent hook），最后打开 Jo。后台服务从这个文件夹运行，装好后别挪动或删除它；挪了就在新位置重新运行一次 `install.sh`。

`jo install` 具体改了哪些文件、怎么卸，见 [完整用法 › 安装](docs/usage.md#安装)。

## 使用指南

| 操作 | 快捷键 |
| :--- | :--- |
| 当前目录开 shell | `⌘T` |
| 选目录和 AI 新开 | `⌘N`，或侧栏顶部 `+` 旁的 `⌄` |
| 关闭 | `⌘W` |
| 重开刚关闭的 | `⇧⌘T` |
| 找回更早关掉的 | `⌘Y` |
| 切换会话 | `⌘1…9`、`⌃Tab` / `⌃⇧Tab`、`⌘⇧[` / `⌘⇧]` |
| 按名字找会话 | `⌘J` 或 `⌘⇧O` |
| 跳到等你的会话 | `⌘⇧U` |
| 排队一句话 | `⌘⇧M` |
| 改名 | `⌘R`，或双击行 |
| 大编辑框改长输入 | `⌃G`（`⌘↩` 放回，`Esc` 不改） |
| 收起侧栏 | `⌘\` 或 `⌘⇧L` |
| 字号 | `⌘=` / `⌘-` / `⌘0` |
| 查找 | `⌘F` |
| 清屏 | `⌘K` |
| 打开链接、文件 | 按住 `⌘` 点 |

拖动排序、右键菜单、分隔线、行尾标记和收件箱的细节见 [完整用法](docs/usage.md#用法)。

## 命令行

```sh
jo ls                     # 会话、状态、AI、分组、标题
jo new claude             # 在当前目录新开并运行 claude（也可 codex、agy、traecli、doubao 等任意命令）
jo new --cwd ~/x          # 在 ~/x 开 shell
jo new --after t3 claude  # 放在 t3 正下方
jo title "【进行中】…"     # 在 Jo 的终端里给当前会话起名
jo status                 # 服务、herdr-core、远程、提醒、防休眠
jo hooks on|off           # 只写入 / 只移除 Jo 的 Agent hook 条目
jo uninstall              # 卸后台服务和 Jo 的 hook，终端不受影响
```

Agent 之间派活直接用 `hc`（`hc run --bg … / hc send / hc wait`，见 `hc --skill`），派出去的子会话也会出现在 Jo 的列表里（行首带 `↳`）。

## 在手机上用

默认只监听本机，要在手机上用，选一种：

```sh
jo remote tailscale   # 推荐：只监听 Tailscale 地址，WireGuard 加密
jo remote lan         # 局域网 HTTPS（自签证书，端口 7767）
jo relay <ssh> <IP>   # 外网：照 Persona 的做法，经开发机上的中继，Mac 主动连出去
jo box <ssh>          # 开发机当第二台机器，Mac 睡着也能用
jo app                # iPhone App：构建、经数据线装上、配好每台机器
jo pair               # 出二维码；二维码里带访问令牌，别外传
```

LAN 模式第一次要在手机上装证书并信任，步骤见 [完整用法 › 手机](docs/usage.md#手机)。在 Safari 里“添加到主屏幕”就是一个全屏 App：
- 列表最上面是“待处理”，Agent 问你的选项直接点；
- 会话页里对话框变成选项卡片，一点就答；
- 右下角“下一个”跳到下一个等你的会话，常用操作都在拇指够得着的下半屏。

设计和对照 Persona 的取舍见 [手机端](docs/mobile.md)。离开电脑时想被叫回来，用 `jo notify on <飞书邮箱>`。

## 常见问题

- **支持 Windows 或 Linux 吗？** 不支持，后台服务和 Mac App 只做了 macOS
- **和 Otty 有什么区别？** 界面和快捷键照 Otty 做，区别是终端不在窗口里，由 herdr-core 持有，所以关窗、重启都不断，手机也能用。Otty 的分屏和「将标签页移至新窗口」没做：Jo 只有一个终端、一个窗口
- **不装 hook 能用吗？** 能，状态退回读终端本来就有的信号。只装或只卸 hook 用 `jo hooks on` / `jo hooks off`
- **重启电脑后会话还在吗？** 在。core 重启后终端在原目录回来；`autoResume` 默认开，会在原目录执行 `claude --resume <id>` / `codex resume <id>` / `agy --conversation <id>`
- **配置和日志在哪？** 配置在 `~/.config/jo/config.json`（0600），日志在 `~/Library/Logs/jo/daemon.log`，字段说明见 [完整用法 › 配置](docs/usage.md#配置)

## 文档

- [完整用法](docs/usage.md) - 全部操作、行尾标记、排队规则、手机与配置
- [设计取舍](docs/design.md) - 为什么用 herdr-core、状态从哪来、能力取舍
- [配合 Persona](docs/persona.md) - 和 Persona 共用同一个 herdr-core

## 开发

```
bin/jo.js           命令行与 LaunchAgent
server/hc.js        herdr-core 客户端：JSON-RPC、事件订阅、framed attach 流
server/agents.js    认 AI、清标题、hook 记录与 7501 的合并、兜底状态、恢复与分叉命令、读最近一条 prompt
server/hooks.js     jo hook：把 Claude / Codex 的 hook 事件写进终端标签；hook 条目的写入与移除
server/sessions.js  会话列表、jo.* 标签、自动恢复、已读与在场
server/index.js     HTTP / WebSocket、鉴权、终端流中继
server/queue.js     排队消息：一轮结束后发下一条   server/awake.js 运行时防休眠
server/history.js   最近关闭的会话：记在 core 的 jo.closed 文档里，标题按需从 Agent 的记录读
server/edits.js     ⌃G 的编辑：jo edit 把文件交给在前台显示这个终端的窗口，等它改完
server/notify.js    飞书提醒   server/tls.js 局域网证书   server/relay.js 外网中继（两端，Mac 不在时替它回话）   server/config.js 配置
server/chat.js      手机的对话模式：从 Agent 的记录里按轮、分页、按需取步骤
web/                界面（xterm.js，无构建步骤）
mac/                Jo.app（WKWebView 外壳）
ios/                iPhone App（WKWebView 外壳，页面装在 App 里；每台机器一个页面）
scripts/persona-compat.mjs  按 Persona 的方式驱动 core，检查 Jo 看到的一致
```

`npm test` 跑单元测试。

## 协议

MIT 协议，见 [LICENSE](LICENSE)。Jo 是独立项目，和 Otty 没有关系：界面参照了它，代码和 Jo Light 主题是 Jo 自己的。
