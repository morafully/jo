# Jo × Persona

写给 Persona 的作者，也写给要同时用两者的人。

## 一句话

Jo 就是一个 herdr-core 客户端：它的所有终端都是这台 Mac 默认 herdr-core 实例（`~/.local/state/herdr-core/default/default.sock`）里的普通终端。Persona node 把这台电脑的引擎选成 **Herdr App（`herdr-core`）** 就能看到、驱动 Jo 的全部会话；Persona 新开的终端也会出现在 Jo 里。双方不需要新协议。

## 已核对的行为

按 Persona `docs/integrations/herdr-core.md` 的映射表，用 `scripts/persona-compat.mjs` 在一个独立 core 上逐条跑过（2026-11-28，herdr-core 0.1.22，Claude Code 2.1.311）；2026-11-29 加了排序、分隔线、hook、排队、未读这些标签之后，在同版本上重跑，8 项仍全部通过：

| Persona 做的 | 结果 |
| --- | --- |
| `terminal.list`，按 `status.app` / 前台 argv 认 Agent | Jo 开的 Claude 终端报 `claude-code` ✅ |
| 前台 pid → `sessions/<pid>.json` 拿会话 id | ✅，和 Jo 恢复用的是同一个 id |
| `terminal.read` 读屏 | ✅ |
| `terminal.send` 发消息 | ✅，Jo 列表同步显示运行中 → 完成 |
| `terminal.run`（无 argv、keep、no_parent、Ghostty 身份、`herdr.seen`）新建 | ✅ 出现在 Jo 列表 |
| `ctrl+c ×2` + `terminal.kill` 关闭 | ✅ 从 Jo 列表消失 |

又用 Persona 自己的代码跑了一遍（同日，nwverse/persona@cf44c73）：`server/internal/herdrcore` 原样编译，`server/internal/node/hostherdrcore.go` 的 `fromTerminal` 及其辅助函数照抄判断逻辑（只把 `host` / `proto` 类型换成本地结构），对着 Jo 管理的 core：

| Persona 的代码做的 | 结果 |
| --- | --- |
| `List` + `fromTerminal`，11 个终端（Claude / Codex / agy / shell，四种状态） | Agent 和状态与 Jo 显示的逐个一致；只有停在“是否信任此文件夹”上、还没报 7501 的 Claude，Persona 是 unknown，Jo 读屏后是“等你” |
| `Prompt` 给空闲的 Agent | 送达，屏幕上出现了这句话 |
| `Prompt` 给 blocked 的 Agent | core 拒收，映射成“对话框开着”，没有输入任何字符 |
| `Prompt` 给 shell | 拒绝，什么都没输入 |
| `Keys`、`Label`（`herdr.seen`） | ✅，Jo 的 `jo.*` 标签不受影响 |
| `Run`（无 argv、keep、no_parent） | 新 shell 立刻出现在 Jo 列表（不算 Jo 开的） |
| `Close`（`terminal.kill`） | 从 Jo 列表消失 |

这一节没经过 Persona hub、手机 App 和配对；经过它们的正式环境实测见下一节。

## 正式环境的接入（2026-11-29）

- 14:07 用户在 hub 上把引擎改成 `herdr` + `herdr-core`（Herdr App），默认仍是 `herdr`；本机节点日志记下了 `engine: now [herdr herdr-core]`。
- 15:27 节点日志 `agents: pane herdr-core:t2v runs session …`：正式 core 上，节点已经列出 Jo 的终端，并按前台 pid 认出它跑的 Claude 对话。也就是说 hub → 本机节点 → herdr-core 的真实链路通了。
- 16:49:56 正式 core 里出现过一个不是 Jo 开的 Claude 终端（t38），十几秒内就被关掉、从 core 删除，同一分钟节点日志里有引擎和会话映射的记录，像是从手机新建后又关了。当时每 10 秒才查一次，没赶上看 Jo 列表是否显示了它；之后改为每 2 秒同时记 core 和 Jo 列表。
- 16:51 从 Persona 新建的 Claude 终端（t3b，core 里的前台是 `env`）每 2 秒记一次：16:51:15 出现在 core 的同一秒就进了 Jo 列表，认作 Claude、空闲；16:51:17 变「等你」；16:51:49 回到空闲；16:53:37 关闭，从 core 删除，Jo 列表里也没了。即正式环境里「手机新建 → Jo 显示 → 状态跟随 → 关闭消失」走通。
- 16:54:47 节点日志：默认引擎改为 `herdr-core`（Herdr App）。
- 17:00 从 Persona 新建的会话（t3f）：17:00:23 出现在 core 的同一秒进了 Jo 列表（先是 shell）；17:00:25 认作 Claude、空闲；17:01:38 手机发消息后变运行中；17:01:42 变完成。至此正式环境里新建、显示、状态跟随、发消息、关闭全部走通。
- 16:48–16:51 三端升到最新正式版 v0.9.1（build 202611190505）：开发机 hub 换 `personad`、`persona-hub`、`persona-manager` 后重启服务（旧版留 `bin/personad.prev`，备份在开发机 `~/persona-backup-202611291644/`）；本机换 `persona-node`、`persona-link` 后重启两个 LaunchAgent（旧版留 `.prev`）。手机是 TestFlight 的 1.0.0 (202611282228)。v0.4.0 及以前的 hub 只会去一个停在 11-07 的地址查更新，所以这次只能手动升；v0.9.1 起改从 GitHub Releases 取。但开发机连不上 release 文件的下载地址（github.com 能开，下载超时），之后 hub 自动更新下载会失败，仍要在 Mac 上下载后传过去。
- 16:54:47 的默认引擎是用 hub 接口 `PUT /api/v1/machines/macbook/engine {"hosts":["herdr","herdr-core"],"default":"herdr-core"}` 改的，herdr 仍然开着。17:00 从手机新建的会话没有指定引擎，落在了 herdr-core（t3f）。
- 17:02 Jo 开的 Claude（t3h，`jo new`）：从手机发消息，让它用 AskUserQuestion 提一个 A/B 二选一的问题。Jo 显示 17:04:12 运行中、17:04:17 等你。手机上弹出从屏幕读出的「Claude 在问你」卡片，点 A 后终端里是 `选哪个？ → A`，Claude 回复「A」；Jo 17:04:53 运行中，17:04:55 完成。17:07 在手机上点「关闭 Agent › 停止并关闭」，17:07:36 Jo 列表里没了，core 里 t3h 为 finished（Persona 关闭时只 kill，不删记录）。
- 审批：Persona 的阻塞式审批钩子只注入它自己启动的 Claude，不装成全局钩子（官方文档说的理由是会和 Otty 这类同步权限钩子叠在一起）。Jo 开的会话靠读屏卡片回答对话框，上一条已验证提问可以这样答。权限确认框这次没测到：这台机器的 Claude 默认 bypass permissions，不会弹权限确认。
- 17:02:44 Persona 新建的 t3f 被关闭并从 core 删除。手机上没有人点关闭，hub 也没记录关闭请求，来源不明。
- 同期节点日志：Persona 往 `~/.claude` 装了自己的 Claude 插件（persona@persona）；提示 `agy` 启动器和登录 shell 里的同名别名冲突。都与 Jo 无关。上面表格里这几项已用 Persona 自己的代码在测试 core 上跑通；hub 网页要手机发的登录链接，Claude 这边登录不了。

## Jo 写什么、不写什么

- 只写 `jo.*` 前缀的标签：`jo`（Jo 开的）、`jo.title`、`jo.last`、`jo.dir`、`jo.seen`、`jo.resume`（`<agent>:<id>:<根 pid>[:<参数>]`）、`jo.resumed`、`jo.hook`（Agent hook 上报的状态）、`jo.order`（组内排序）、`jo.unread`（手动标的未读）、`jo.queue`（排队待发的几句话，原文，Persona 能读到同一个 core 就能读到它）。分隔线不在终端上，在 core 的 `jo.dividers` 文档里（每条一个 id、组名、组内排序键和文字）。
- 不写 `herdr-app` 布局文档，不碰 `herdr.*` 标签。所以 Persona 里 Jo 的终端按目录归组（`dir:<目录>`），和 Jo 自己的分组一致。
- Jo 开终端用 `keep: true`、`no_parent: true`，带一个交互登录 shell（`zsh -l -i -c '<命令>; exec zsh -l -i'`），这样 `cc` 这类别名能用，Agent 退出后 shell 还在。
- 重启后 Jo 会在恢复出来的新 shell 里自动打 `claude --resume <id>` 等命令（只在根 pid 变了、且没恢复过的时候）。如果 Persona 也对这类终端做恢复，两边会撞：建议 Persona 看到 `jo.resumed=<当前 pid>` 就不再恢复，或者我们约定由一方做。

## 可以一起商量的

1. **恢复的归属**：上面那条，二选一或用标签互相让。
2. **实时终端**：Persona 对 herdr-core 目前不做 Live terminal（文档里标了 ❌，回退到读屏）。Jo 的网页已经在做 framed attach 中继，如果 Persona 想在 App 里内嵌，可以直接打开 Jo 的 `/#s=<地址>`，或复用同样的做法。
3. **Codex 的状态**：Codex 0.153 不发 7501。Jo 用标题转圈和读屏兜底；Persona 也有自己的 `codexTurnOver`。如果 Persona 那边有更准的信号，Jo 可以改成读 Persona 写的标签。
4. **标题**：用户的项目规则会给会话起 `【进行中】…【未沉淀】` 这样的名字。Jo 优先用 Claude 会话文件里非占位的 `name`；Persona 的 `/rename` 会落到同一个地方，两边自然一致。
