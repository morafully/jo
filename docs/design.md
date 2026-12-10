# Jo 设计

## 要解决什么

| 来源 | 要求 | Jo 的回答 |
| --- | --- | --- |
| 不用 Orca | 界面冗杂、很多用不上的能力 | 只有列表 + 终端。可以装 hook，但只装状态上报这一种：带标记、可整体卸掉，不装也照常工作（见“状态从哪来”） |
| 不直接用 Otty | 不持久化、手机上用不了 | 终端交给 herdr-core 持有，界面只是客户端；同一套页面给桌面和手机 |
| 对齐 Otty | 展示样式和操作原则：左右两列 + 命令行、极简 | 配色是 Jo 自己的浅色主题 Jo Light，整体观感对照 Otty 的 Paper 调，色值都是重新取的，不照搬它的主题文件；行距 38pt、选中态、绿点、转圈都按截图量尺寸；组名照 Otty 取色，字号比会话标题大一号，好和会话分开；新建/切换/关闭靠快捷键和 `jo` 命令 |
| 红框 | 标出当前用的是哪个 AI | 标题后紧跟这个 AI 自己的图标（Claude 的菊花、Codex 的结、agy 的像素 A，由 Codex 生图；TRAE 的方框照它 TUI 里的标志画，豆包的头像取自 Doubao.app 的图标），鼠标停上去显示名字；只在它运行时显示 |
| 工作台文章 | Agent 工作台的基本能力，界面简化 | 见下面“能力取舍” |
| 开源方案 | 有开源的就参考并魔改 | 运行时直接用 herdr-core（Apache-2.0）；接入层、状态、远程参考 Paseo / T3 Code / Orca / Persona 的公开实现 |
| Persona | 设计时支持介入 | Persona 已把 herdr-core 当引擎（它叫“Herdr App”），Jo 不另起协议，见 [persona.md](persona.md) |

Otty（io.appmakes.otty）是闭源的，没法 fork。GitHub 上的 `otty-shell/otty` 是另一个产品（OTTY，Rust 原生块式终端，alpha），没有独立运行时，也到不了手机，所以不以它为底。

## 选型：运行时切在哪里

文章的核心结论是“运行时越独立，关窗不断、多端同构越容易”。五款里只有 Herdr 把“谁持有终端”单独拆成了进程：

| | 运行时 | Agent 接入 | 为什么不直接拿来用 |
| --- | --- | --- | --- |
| Orca | Electron 主进程 + 终端 daemon | PTY + 结构化，状态 hooks 优先 | 3.5 万个文件，正是要逃离的那个；默认装 hooks |
| T3 Code | 独立 server，事件溯源 | 结构化（Agent SDK、app-server、ACP） | 不是终端形态；桌面托管模式关窗即停 |
| Cindy | 胖客户端 | 结构化 | 面向大众、依赖官方云 |
| Paseo | daemon + 多客户端 | 结构化为主 | 7.9k 文件；界面是 Chat，不是 Otty 式终端 |
| **Herdr（herdr-core）** | **holder 持有全部 PTY，core 可崩可升级** | **只有 PTY，状态只认 OSC 7501** | **拿来当运行时**：189 个文件、OpenRPC 只增不减、`hc` 本身就是 Agent 派活的 CLI |

于是 Jo = herdr-core（原样）+ 一个很薄的服务（jod）+ 一套页面 + 一个 WKWebView 外壳：

```
                     ┌──────────── 这台 Mac ────────────────────────────────┐
 Jo.app ─────┐       │  jod (Node)                    herdr-core (hc)       │
 浏览器/PWA ─┼─ HTTP/WS ─▶ 会话列表、jo.* 标签    ◀── JSON-RPC ──▶ core ──▶ holder ─▶ PTY: claude / codex / agy / shell
 手机 ───────┘  (令牌)  │  终端流中继、自动恢复、提醒   unix socket   (屏幕、事件、标签)    │
                     │                                    ▲                        │
                     │  Persona node ─────────────────────┘ 同一个 socket          │
                     └───────────────────────────────────────────────────────────┘
```

- **jod 可以随时重启**：它不持有任何程序，状态在 core 的标签里（`jo.title` 手动标题、`jo.last` 最后的 Agent 标题、`jo.dir` 分组目录、`jo.seen` 已读时间、`jo.resume` 恢复记录、`jo.hook` Agent hook 上报的状态、`jo.order` 组内排序、`jo.unread` 手动标的未读），分隔线是项目组的，在 core 的 `jo.dividers` 文档里，项目组之间的顺序在 `jo.groups` 文档里，双击组名起的显示名在 `jo.names` 文档里（组本身仍按文件夹名认，顺序和分隔线不受影响）。所以桌面、手机、Persona 看到的标题、分组、顺序、已读都一样。
- **顺序**：组默认按组里最早创建的会话排，新建会话不会让组跳位置；拖动组名（`/api/group/move`）把各组名字按新顺序写进 `jo.groups`，之后文档里有的组照它排，没有的（新项目）接在后面、仍按最早会话排，暂时没有会话的组也留着原来的位置。组内按 `jo.order` 升序，没有这个标签就用 `-创建时间`，所以新会话在组内第一个。拖动（`/api/order`）把 `jo.order` 写成新邻居两个值的中点，排到组尾用最后一个值 + 1；分叉出来的会话写在原会话和它下一个会话的中点，正好在原会话下方。拖动期间列表不重绘（WebKit 里重绘会让拖动无声结束、收不到 drop），松手后补一次。`hc run` 派出的子会话跟在父会话下面。
- **core 用干净环境启动**：实测从 Agent 会话里起的 core 会把 `CLAUDE_CODE_CHILD_SESSION` 等变量传给每个 shell，Claude 因此关掉了会话记录。jod 和 `jo` 起 core 时只保留登录本身的变量（同 herdr-core 的 `restart-core.sh`）。
- **尺寸**：herdr-core 让“最后活跃的查看者”决定终端尺寸。手机打开就按手机宽度重排，回到桌面一聚焦就恢复（已实测交接）；桌面窗口一直在前台、或手机页面一直开着时没有聚焦事件，在这一端动一下鼠标、点一下、滚一下或碰一下屏幕就恢复。

## 状态从哪来

**先看 Agent 的 hook。** `jo install`（或只装这部分的 `jo hooks on`）往 Claude 的 `settings.json` 和 Codex 的 `hooks.json` 末尾追加 `jo hook <agent> <事件> "$PPID"` 条目，命令末尾带 `#jo-hook` 标记；`jo uninstall` / `jo hooks off` 只删带标记的条目，Otty 的、用户自己的声音、标题、fork 脚本都不动。写文件走临时文件 + 改名，保留原缩进和权限。

- **不拖慢、不弄坏 Agent**：这些条目在每个会话的每次工具调用都会跑，包括 Otty 里的。条目先在 shell 里测 `$HC_TERMINAL_ID`，不在 herdr-core 终端里就到此为止（实测约 7 ms，就是 `/bin/sh` 启动）；在的话把 `jo hook` 连同 stdin 里的 payload 放到后台（fd 3 传 stdin，整组输出指到 /dev/null，Agent 不等它），实测约 8 ms。`jo hook` 只连这个终端所属的 core（`$HC_TERMINAL_SOCKET`），超时 1 秒，吞掉所有错误，从不往 stdout 写字。
- **写什么**：`jo.hook` 一个 JSON：`agent`、`pid`（它代表的前台进程）、`sid` 会话 id、`state`、`at` 时间、`tool` 正在跑的工具名、`bg` 还在跑的后台任务数、`why`（`question` / `plan` / `permission`，或 Claude StopFailure 的错误类别，如 `rate_limit`）、`todo` 待办 `[完成, 总数]`、`transcript` 会话记录的路径。只有状态、名字、计数和 id，不写 prompt 和回复。
- **它代表谁**：hook 的 `$PPID` 必须是终端的前台进程，或前台包装脚本（`claude-sg`、Codex 的 node 启动器）的子进程；Agent 自己跑的 `claude -p` 不算。pid 对不上的记录（Agent 已退出、同一个 shell 里换了新 Agent）一律不看。Codex 会在同一进程里开一个起标题的副线程，也触发 hook，但它没有 `transcript_path`，跳过。
- **和 7501 怎么合**：hook 的记录是最新消息时以它为准；程序自己的信号在它之后变了、且说法不同（Claude 的 7501，Codex 的标题转圈停了），就听程序的。Esc 打断一个回合不触发任何 Claude hook，靠的就是这一条。只有 hook 知道的两件事压过 7501：Stop 时还有后台任务（`background_tasks` 里 `running` 的）算运行中，不亮绿点，任务结束后 Claude 会自己开一轮再 Stop；回合失败的原因。
- **会话 id**：hook 给的 `sid` 优先于 `sessions/<pid>.json`（`/clear`、`/resume` 后也是当前那个），用于重启后的恢复和分叉。
- **“正在做什么”**：`tool`、`todo` 来自 hook；最近一条 prompt 的第一行由 jod 按需读 Agent 自己的会话记录（只读 `projects/` 和 `~/.codex/sessions/` 下的 `.jsonl`），只放在内存里，不进标签、不写文件。会话 id 不进列表推送，只有 `/api/session-id` 按需给出，所以明文 id 和 prompt 不会出现在同一份数据里。

没装 hook、hook 还没报过、或者记录过期时，回到下面这些终端本来就有的事实：

| Agent | 认出它 | 状态 | 标题 | 恢复 id |
| --- | --- | --- | --- | --- |
| Claude Code 2.1.311 | `status.app = claude-code`，或 argv[0] | OSC 7501（自带） | `sessions/<pid>.json` 的 `name`（只认 hook / 手动起的名，不认 `<目录>-<n>` 占位名），否则终端标题 | 同一文件的 `sessionId` |
| agy 1.5.18 | `status.app = antigravity` | OSC 7501（自带，blocked 带原因） | 终端标题 | `presence/<id>.lock`（lsof），否则 `--continue` |
| Codex 0.153 | argv `node …/codex` | 不发 7501：标题转圈 = 运行中，转完 = 完成（启动时的 MCP 转圈不算）；空闲时读屏底部认对话框 = 等你 | 标题去掉转圈和 ` \| 目录` | 标题里的线程 UUID |
| TRAE CLI（Coco 0.121.1） | argv[0] 是 `traecli` / `trae-cli` / `trae-agent` / `coco`，且 lsof 看到可执行文件是 `…/coco/coco` | 不发 7501，不设标题：只有读屏认对话框 | 无 | 它开着的 `coco/sessions/<id>/session.log`（lsof），否则 `traecli --resume`（由 Coco 自己挑） |
| TRAE CLI Next 0.217.0 | 同样的名字，lsof 看到可执行文件是 `…/traex`；或 argv[0] 就是 `traex` | 同上（只看过登录页） | 无 | 拿不到，恢复用 `traex resume --last`（按目录取最近一次） |
| 豆包 CLI 2.38.4 | argv `node …/doubao`（npm 装的启动脚本） | 同上（没实际跑过） | 无 | 拿不到，恢复用 `doubao -c`（按目录取最近一次） |

这些兜底来源都保留：程序自报的 7501、前台进程、标题、Agent 自己写的会话文件、屏幕文字。Codex 有 hook 记录时不再读屏。

**和 Otty 双开**：Otty 自己的 hook 在 Jo 终端里照样触发。实测（Otty 1.6.5）：Jo 终端里的 Claude 跑完 SessionStart / UserPromptSubmit / Stop，同目录的 Otty 标签不论在跑 Claude 还是只是 shell，状态都没变。

**标题**：Claude 的标题照旧来自它自己的会话名。用户的标题脚本在 Jo 终端里把 `jo.title`（手动改名）当成“标签页的手动名”，下一次提交 prompt 时同步成 Claude 的 `sessionTitle`；起草的标题走 Claude 自己的会话名，不写 `jo.title`，免得把它当成手动名而挡住以后的改名。

“等你”和“没看过的完成”是同一条注意力管线：行尾点 → 侧栏顶部铃铛的橙点（手机上是左下角计数）→ Dock 角标 → 窗口不在前台时发飞书卡片。正在看的会话不会亮。

## 持久化

1. **关窗、重启 Jo**：程序在 holder 里，不受影响；重新打开先拿 core 的当前屏幕和 3000 行历史。
2. **core 崩溃或升级**：herdr-core 的 holder 交接负责（它的 CI 跑升级测试；本机没有实测过）。
3. **重启电脑**：Jo 建的终端都带 `keep`，core 起来后在原目录给一个新 shell（herdr 的原则是绝不重跑原命令）。jod 看到根进程 pid 和恢复记录里的不一样，就在新 shell 里执行 `claude --resume <id>` / `codex resume <id>` / `agy --conversation <id>`，带上原来的 `--dangerously-skip-permissions` 一类参数。这只是重新打开对话，不会续跑任何任务。实测过的是模拟重启：先停 jod，再停 core（所有程序结束），用干净环境重启 core，最后启动 jod；Claude 会话连同之前两轮对话回来，同一个新 shell 只恢复一次（`jo.resumed`）。真实关机重启还没测。
4. 登录自启：LaunchAgent `dev.jo.daemon`（KeepAlive），它负责把 core 拉起来。

正常退出 Agent（同一个 shell、pid 没变）会清掉恢复记录，不会被“恢复”。

## 手机与远程

| 方式 | 加密 | 怎么开 |
| --- | --- | --- |
| 本机（默认） | — | `127.0.0.1:7766` |
| Tailscale | WireGuard | `jo remote tailscale`，只监听 100.x 地址 |
| 局域网 | HTTPS：Jo 自己的根证书签发服务器证书（P-256，825 天，SAN 含本机 IP 和 `.local` 名）；Mac 换了地址只重签服务器证书，根证书不变 | `jo remote lan`，端口 7767；手机装一次根证书 |
| 中继（照 Persona） | 手机到中继是 HTTPS（Jo 根证书签发），Mac 到中继是 TLS + 中继密钥；令牌仍由 jod 校验 | `jo relay <开发机>`：中继在开发机上，Mac 主动连出去，手机连 18767 |
| 开发机这台（照 Persona 的节点） | 同一张中继证书；开发机的 jod 只听本机，有自己的令牌 | `jo box <开发机>`：开发机自己的 herdr-core 和 jod，中继在 18769 直接转给它，Mac 睡着也能用 |
| iPhone App | App 来源 `jo://app`，jod 只对它放开跨域；令牌在钥匙串 | `jo app`：页面装在 App 里，每台机器一个页面，列表汇总所有机器 |
| Persona | Persona hub 的 TLS + 配对 | Persona 手机 App 选 Herdr App 引擎 |

所有 API 和 WebSocket 都要令牌（常量时间比较），并拒绝跨站 Origin（防止别的网页借浏览器连本机终端）。令牌只放在 URL 片段 `#k=`（不会发到服务器日志），进浏览器后存在本地。局域网明文 HTTP 不提供：在公司网络上，明文令牌等于把 shell 交出去。

## 能力取舍

| 文章里的能力 | Jo |
| --- | --- |
| 并行多个 Agent、一眼看出谁在干活谁在等人 | ✅ 列表 + 行尾标记（照 Otty：转圈、举手、警告、绿点）+ `⌘⇧U` + 铃铛收件箱；悬停卡片照 Otty 给标题、正在跑的命令或最后一句回复、目录 |
| 几十个会话的组织（Otty 主页对比里缺的） | ✅ 组内拖动排序、拖组名整组挪位置、新会话和分叉紧跟当前会话（Otty 的 after-current）、分隔线、标为未读、`⌘⇧O` 按名字切换、右键菜单；组内顺序在 core 标签里，组的顺序和分隔线在 core 文档里，各端一致 |
| 排队下一句 | ✅ `⌘⇧M` / 手机“排队”：这一轮结束后发出，不插进正在跑的回合 |
| 终端日常操作 | ✅ `⌘F` 查找、Mac 行编辑键、`⌘K`、⌘ 点击打开链接和文件、表格里被拆开的长链接整条可点、拖文件进来插原路径 |
| 运行时与界面分离、关窗不断 | ✅ herdr-core |
| 多端同构（桌面 / 手机 / CLI 同一批会话） | ✅ 同一套页面 + `jo`/`hc` 命令 |
| 远程、手机 | ✅ Tailscale / 局域网 HTTPS；或经 Persona |
| 推送、按在场决定打扰 | ✅ 飞书卡片（可选），有窗口在前台不发 |
| 历史会话恢复 | ✅ 重启后自动 resume |
| Agent 派 Agent | ✅ 直接用 `hc run/send/wait`（父子、草稿等待、blocked 保护都是 core 的） |
| 审批卡 | ✅ 手机：Agent 停在有选项的对话框上时，从屏幕读出问题、命令和选项，排成卡片，点一下就答；待处理里不进会话也能答。答之前再读一次屏，对话框变了就不按键。桌面仍在终端里答（见 [mobile.md](mobile.md)） |
| 每任务一个 worktree、diff 行批注、PR/CI 回路 | ❌ 不做（需要时在终端里用 git / gh / Agent 自己做） |
| 内置浏览器、模拟器、computer use、bot、IM 连接器、插件市场、结构化 Chat、多账号、用量面板 | ❌ 不做 |

## 已知限制

- Codex 不发 7501。装了 hook 后状态来自 hook，但 Codex 第一次见到新 hook 会要你审一次（Hooks need review）；没装或没审时，状态靠标题和读屏兜底，读屏只认几种对话框文字。Codex 的回合因 API 出错结束时不触发 Stop，状态靠标题转圈停下兜底成“完成”。
- 后台任务一直跑（比如 `run_in_background` 起的开发服务器）时，那一行一直是运行中，期间跑完的回合不亮绿点。
- `todo` 只认 TodoWrite 和 TaskCreate / TaskUpdate 的 hook 数据；本机 Claude 2.1.311 会话里这两类工具都不可用，实际一直为空。
- agy 的会话 id 只在它持有 presence 锁时拿得到，拿不到时恢复用 `agy --continue`（按目录取最近一次）。
- TRAE CLI 和豆包 CLI 没有 hook 接入，也不发 7501，行尾只在读屏认出对话框时显示“等你”，看不出运行中和完成。TRAE CLI Next 和豆包 CLI 拿不到会话 id，关掉后 `⇧⌘T` / `⌘Y` 只能当普通 shell 找回（原目录和屏幕文字），不续接对话；重启后按目录续接最近一次，同一目录开过几个会话时可能接错。这两个只在没登录时看过，登录后的标题、对话框和续接都还没在真实会话里验证。
- 远程机器（`hc machine add`）的终端会出现在列表里（组名前带机器名），但没测过。
- 手机端是网页（可以加到主屏幕），没有原生推送；离开时的提醒走飞书。选项卡片只认 Claude、Codex 这类编号或带 `❯` 标记的单选列表；多选（☐）和认不出的对话框仍用键行回答。
- iOS Safari 不认 `halt`：手机上列表行和顶栏标题里的【】改用 span 加 -0.5em 边距收掉空的半边，量下来和桌面 `halt` 的结果一致；其他地方的标题在手机上不出现。iOS 没有 ⏺ 的文字字形，页面在写进终端前把它换成同形的 ●。
- Claude 全屏模式在读鼠标：点在链接上的普通点击不再传给它（否则它会自己用默认浏览器打开），所以没法从链接上开始拖选，按住 ⌥ 拖仍能选。
- ⌘K 只清这一屏；切换会话再回来，core 的历史会重新铺上。
