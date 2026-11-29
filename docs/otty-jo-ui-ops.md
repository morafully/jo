# Otty 与 Jolin 桌面两列对照

本轮比较左侧会话列表、右侧终端和相关窗口操作。Otty 是本机 1.6.5。Jolin 正式版位于 `~/Applications/Jolin.app`，连接 7766。重开正式前端后确认端口仍为 7766，02:39 和 03:53 两次更新分别保留实测记录；目前的行尾状态、悬停和铃铛收件箱以文末 03:53 版为准。表内「记录」指此前用 Codex 内置 Computer Use 实际操作留下的编号。更新前的结果和重开后的复测分别注明。「原窗」指指定的 Otty 双组窗口。「同版本专用窗」指运行相同 Otty 原生代码、使用独立测试目录的窗口。[交接范围](otty-jo-brief.md) · [逐项原始记录](otty-jo-results.md) · [Otty 原生菜单快捷键](~/Library/Caches/jolin/parity/otty-menus.tsv:80)

**组旁的＋按悬停显示。** Otty 指针停在组名或该组任一会话行时，组名变深并出现＋。新建的主入口在侧栏顶部红绿灯右边，指针进入侧栏才看得到「＋⌄」。底部没有新建入口。Jolin 已采用同一位置，还保留桌面的手机按钮。[Otty 组内悬停](~/Library/Caches/jolin/parity/otty-original-toolbar/2-row-below-group-continuous.png) · [Otty 顶栏](~/Library/Caches/jolin/parity/otty-original-toolbar/pointer-on-new.png)

**两列的主要尺寸已对齐。** 在同一 3024×1686 px 窗口下，两端分栏线、38 pt 会话行距、35 px 终端行距和分栏至首字 9 pt 内边距一致。Jolin 第一行标题约高 1.5 pt，右侧标题显示选中会话名，Otty 的这张原窗显示「Otty」。406 pt 是本次对齐的栏宽。[同尺寸测量](#同尺寸窗口测量)

**修补顺序建议。** 先统一直接点击与 ⇧⌘O 切入完成行的消读行为，再复核子程序退出后的旧行分组。接着补会话跨组移动和跨会话正文查找。读屏文本、只读保护、富文本或 ANSI 复制、滚屏导出、字符排版及会话菜单仍有差异，各自的复现与验收条件见下表。[按场景的差异和验收](#仍值得改的两列差异) · [03:53 复测](#desktop-retest-7766)

## 1. 界面

### 指定双组 QA 窗口的五项补测

连续移动指针的原窗截图纠正了此前只看「从终端直接移入」三帧所得的结论。组内有＋，行尾有×，都随悬停出现。下表把截图能直接看出的状态、协作者的前台点击结果、独立副本的操作结果分别注明。

已按完整窗口标题定位 `/tmp/otty-jolin-cua-hxgk_luz`。原版窗口当次有 5 个标签，能匹配两个指定项目。活动标签是 QA 根目录的空闲终端。下表的「指定原窗」与同版本专用副本分别注明。

| 项 | Otty 实测 | Jolin 实测 | 差异 | 建议 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 组头右侧 | 常态无＋。悬停第一组组名，右侧出现＋；悬停第二组的会话行，第二组组名变深、右侧出现＋，第一组恢复常态。直接从终端移入第二组的单组三帧没有捕捉到这个效果，侧栏内连续移动的图 2、5、6 捕捉到了 | 前版在组头悬停时出现＋，实点能在该组目录开 shell；02:39 版把选中项固定在 B，再将指针由 A 行移到 B 行，两帧都仅对应组出现右侧＋ | 两端均有组内新建入口 | 对齐到 Otty | [悬停组头](~/Library/Caches/jolin/parity/otty-original-toolbar/6-group-header-first-continuous.png) · [第二组行与＋](~/Library/Caches/jolin/parity/otty-original-toolbar/2-row-below-group-continuous.png) · [第一组行与＋](~/Library/Caches/jolin/parity/otty-original-toolbar/5-row-hover-restore-continuous.png) |
| 红绿灯同行的右半部与侧栏底部 | 指针在终端区时顶栏为空；进入侧栏后，红绿灯右侧出现＋、下拉箭头、带蓝点的铃铛及收起侧栏图标。悬停＋和箭头出现分段底。协作者在指定原窗底部空白处停留，底部没有新建或菜单按钮 | 02:39 版已把新建、下拉、手机、铃铛及收起移至顶栏；连接 7766 的桌面底部整条为空。动作回执见本节复测 | 桌面新建的位置已对齐。手机是 Jolin 的保留入口 | 保留 Jolin（手机入口按需求保留） | [指针离开](~/Library/Caches/jolin/parity/otty-original-toolbar/terminal-away.png) · [顶栏显现](~/Library/Caches/jolin/parity/otty-original-toolbar/pointer-on-new.png) · [原窗底部悬停](~/Library/Caches/jolin/parity/otty-orig-hover/4-sidebar-bottom-blank.png) · [Jolin 顶栏](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest2-toolbar.png) · [Jolin 底部](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest2-sidebar-bottom.png) |
| ⌘T 新行位置与当前设置 | 安装版配置是 `after-current`（当前项之后）。同版本专用副本有 9 行，从第 4 行按 ⌘T：公开接口把新项列为第 5 个，但按创建时间排序的侧栏在一分钟后仍把新行画在第 10 个、即底部。指定原窗在中间行按键的独立前后帧仍缺。当前额外观察来自同版本窗口 | 组旁＋和 ⌘T 分开核验。前版组旁＋把新行放在组首；新版顶栏＋已验目录，未把旧行顺序外推为新版本结果 | 设置值不能证明实际置顶或置底，尤其原选中行可能恰好位于末尾 | 对齐到 Otty | [原版设置回读](~/Library/Caches/jolin/parity/otty-new-tab-position.txt) · [副本可见次序](~/Library/Caches/jolin/parity/otty-new-tab-after-current.png) |
| 行悬停，右端关闭叉 | 两个组的普通行各有一张正例：行变浅灰，标题变深，行尾出现×，同时所属组名变深并出现＋。协作者另在非前台窗口点击普通行，第一击只激活窗口 | 02:39 版从终端移入普通行时实见行色变浅、×、组名字色变深和组＋同时出现，AX 列出「关闭（⌘W）」。协作者前台实点确认 Jolin 的非前台首击也只激活窗口 | 以第二组行和另一组 QA 行交叉核对 | 对齐到 Otty | [第二组行](~/Library/Caches/jolin/parity/otty-original-toolbar/2-row-below-group-continuous.png) · [第一组行](~/Library/Caches/jolin/parity/otty-original-toolbar/5-row-hover-restore-continuous.png) |
| 行和组名的右键菜单 | 同版本专用双组窗的普通终端行完整 16 项见第 2 节。组头菜单按顺序为「重命名...、New Tab」，GROUP 下 No Grouping、By Project、By Date、收件箱，ORDER 下 Created Time、Updated Time，DIVIDER 下 Insert Divider、Remove All Dividers，最后 Toggle Tabs Panel。指定原窗未能另取菜单截图 | 02:39 版普通 shell 行的 12 个条目见第 2 节 | 组头与会话行各有上下文，文件标签也有独有项目 | 对齐到 Otty | [Otty 普通行菜单](~/Library/Caches/jolin/parity/otty-tab-context-menu.png) · [Otty 组菜单](~/Library/Caches/jolin/parity/otty-group-context-menu.png) · [新版 Jolin shell 行菜单](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-new-menu.png) |

Otty 悬停项已补

指定原窗的悬停截图已复核。行、组右键与从中间行按 ⌘T 的交叉实测来自同版本专用窗口。指定原窗的组＋点击后目录、顶栏下拉条目、从中间行按 ⌘T 的前后顺序，以及两份右键原窗截图，仍缺该窗的动作证据。内置 Computer Use 的最后一次安装版绑定等待 120 秒后超时。[原窗绑定记录](~/Library/Caches/jolin/parity/otty-original-toolbar/installed-binding-120s.json)

指定 QA 原窗的同尺寸常态图还量到：第一组组名墨迹 y=87–107，第一条标题墨迹 y=148–169。红绿灯中心 y≈32、底约 y=46，至第一条标题约 102 px（51 pt）。两行同名 QA 标题的首墨点分别为 y=225 和 301，中心距正好 76 px（38 pt）。第二组组名墨迹 y=439–459。下图均裁到对应区域。[原窗首组及行高](~/Library/Caches/jolin/parity/otty-requested-upper-groups.png) · [第二组](~/Library/Caches/jolin/parity/otty-requested-second-group.png)

### Jolin 02:39 版桌面复测

正式实例为本机 7766。已退出并重开正式应用；为把操作准确送到 7766，又退出并重开了使用相同原生代码的 Parity 客户端。该客户端的界面地址为 7766，三份前端资源与工作区逐字节相同。原生窗口像素尺寸为 3024×1686。[专用前端重开与资源摘要](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post-0239-restart.json)

| 项 | 本轮结果 | 证据 |
| --- | --- | --- |
| 同尺寸对齐 | 指定 Otty 的已保存宽度与新版 Jolin 默认宽度相同，两窗竖线均在 x=812–813，即 406 pt。Otty/Jolin 首组分别在 y=87–107 / 85–102，首条标题在 y=148–169 / 145–168。两端会话行距均为 76 px（38 pt），终端行距均为 35 px。Jolin 分隔线厚 2 px（1 pt）。两端同取字形与右栏底色边界，正文首墨 x=832、底色从 x=814 开始，相差 18 px（9 pt）。 | [Otty 首组](~/Library/Caches/jolin/parity/otty-requested-upper-groups.png) · [Jolin 行距](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest2-identical-row-pitch.png) · [Jolin 字行](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest2-repeated-terminal-lines.png) |
| 悬停和底部 | Jolin 常态的空闲行无×。固定选中 B，悬停 A 时仅 A 的组＋与行×出现；移到 B 时仅 B 出现两者。两帧同时保留另一组右端，组名字色也随指针切换。正式 7766 连接正常时底部整条为空。同一前端另接临时本机 55452 的独立无会话实例，服务真实返回 core=false 时，底部显示「herdr-core 未连接」。Otty 的两组有相同悬停联动。 | [Jolin 常态](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-rows-idle.png) · [选中 B、悬停 A](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-dual-group-hover-a.png) · [选中 B、悬停 B](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-dual-group-hover-b.png) · [Jolin 已连接](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-footer.png) · [断开对照](~/Library/Caches/jolin/parity/jolin-toolbar-7766/isolated-core-disconnected-footer.png) · [Otty 九帧控件](~/Library/Caches/jolin/parity/otty-original-hover-controls.png) |
| 顶栏各入口 | 指针移回正文时只剩红绿灯，移到侧栏显示＋、⌄、手机、铃铛和侧栏开关。点＋后在新 shell 执行 pwd，结果就是原测试目录。⌄弹出带该目录、命令、取消和打开的新建框。手机只验桌面弹窗。当时铃铛带橙点，实点从空闲行跳到待处理的测试 Codex。03:53 版已改成蓝点并打开收件箱，见文末实测。点侧栏图标收起，⌘\ 恢复。 | [离开](~/Library/Caches/jolin/parity/jolin-toolbar-7766/away.png) · [移入](~/Library/Caches/jolin/parity/jolin-toolbar-7766/over.png) · [＋与 pwd](~/Library/Caches/jolin/parity/jolin-toolbar-7766/plus-pwd.png) · [⌄与新建框](~/Library/Caches/jolin/parity/jolin-toolbar-7766/more.png) · [铃铛目标](~/Library/Caches/jolin/parity/jolin-toolbar-7766/bell-target.png) · [收起](~/Library/Caches/jolin/parity/jolin-toolbar-7766/hidden.png) |
| 拖动窗口、同组排序 | 顶栏空白同一点双击实际放大，再双击还原，矩形从 (116,46,1280,820) 到 (0,33,1512,872) 再回原值。同点前台拖、右侧原生标题栏对照拖均无位移，尚不能判断真人拖窗。同组排序协作者前台真实指针排成新次序；内置 Computer Use 两次反向拖均未改变次序。 | [窗矩形正反对照](~/Library/Caches/jolin/parity/jolin-toolbar-7766/verification.json) · [双击放大](~/Library/Caches/jolin/parity/jolin-toolbar-7766/drag-area-zoom.png) · [后台行拖动](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-drag-alternate.png) |
| 行尾×与右键菜单 | 空闲行移入可见×；在该位置点运行 sleep 的测试行，首点提示「还在运行，再按一次 ⌘W（或再点 ×）关闭」，行仍在。时限内第二点只关闭该行。新版普通行菜单的 12 个条目与 Otty 的 16 项见第 2 节。 | [首次关闭提示](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-busy-armed-full-right.png) · [普通行菜单](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-new-menu.png) |
| ⇧⌘T | 普通 shell 恢复手动标题、cwd、关闭前输出及更早三行，旧 PID 47694、新 PID 51678；真实 Claude 以新的进程续回同一对话，成功回答只有上轮才含的随机标记。 | [普通 shell 恢复后尚未输入](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-reopen-restored-before-input.png) · [真实 Claude 续答](~/Library/Caches/jolin/parity/jolin-agent-reopen-7766/after-continue.png) |

Jolin 复测已补

**03:12 后的取样版本。** 双组悬停、跨组拖动和标题点击使用较早的原生客户端连接正式 7766。03:07 更新后服务实际提供的 app.js 摘要为 bbbc4a42452a，与工作区一致；03:12 重装的原生二进制也已变化。各项以所列截图对应的操作时刻为准。[原生壳及 7766 资源核验](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-sidebar-source.json)

### 同尺寸窗口测量

| 项 | Otty 实测 | Jolin 实测 | 差异 | 建议 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 侧栏宽度与分栏线（沿用已保存值） | 安装版 QA 窗 3024×1686 px。侧栏 x=0–811，分栏线 x=812–813，终端区从 x=814 开始 | 已把正式版原生窗口拖到相同的 3024×1686 px。保存的侧栏宽 924 px（462 pt），分栏线 x=924–925。拖窄时正文重排，拖回恢复 | Jolin 的 462 pt 来自已保存的手动拖动。本机 Otty 已保存 406 pt，Jolin 默认也是 406 pt。Otty 1.6.5 空配置另读为 220 pt；本轮以用户眼前的布局为准 | 保留 Jolin（默认宽度匹配用户现有 Otty） | [侧栏顶部](~/Library/Caches/jolin/parity/otty-sidebar-top.png) · [原版外观设置](~/Library/Caches/jolin/parity/otty-visible-config.json)；记录 39 |
| 第一组、首行与卡片内边距 | 首组文字「~」最左墨点 x=37、约 y=95。首行白色外框从 (15,119) 到 (796,192)，含边框 782×74 px；标题最左墨点 x=37，距外框左缘 22 px | 同尺寸正式窗，红绿灯中心 y=32、直径 28 px，灯底到第一条会话文字的顶端相距约 121 px（60.5 pt）。首个组名墨迹 y=106–123。02:39 更新后同尺寸首组 y=85–102、首行 y=145–168；两条同前缀标题相距 76 px（38 pt），与 Otty 匹配 | 指定双组原窗另有两行同名样本，相邻行 76 px，红绿灯下沿到首行文字 102 px；见上方原窗局部图 | 对齐到 Otty | [首组和首行](~/Library/Caches/jolin/parity/otty-sidebar-top.png) |
| 选中行边框、底色和圆角 | 选中行白底，约 2 px 浅灰边框，采样约 #DFDEDC，角半径约 8–9 px。截图不足以分离阴影与 JPEG 过渡色 | 同尺寸样本 x≈16–908，y≈900–972，卡片约 446×36 pt，白底。标题字芯 #1A1A1A，边色约 #DFDFD7。非选中行悬停的大片底色为 #EBEAE5 | 旧版 Jolin 的白卡高约 36 pt，Otty 原窗约 37 pt。新版相邻行距两端均为 38 pt。卡片宽度随已保存的栏宽而变 | 对齐到 Otty | [选中行](~/Library/Caches/jolin/parity/otty-sidebar-top.png) |
| 右侧标题栏 | 此独立 QA 窗顶部显示灰色「Otty」，字墨外接约 51×24 px，深部像素约 #807F7D；同版本专用窗里把手动标签名改为 QA-DAILY-RENAMED，侧栏和顶栏同步更新 | 新版右侧顶部显示当前测试行的手动标题「【已完成】测试标题 B」，旧版清空标题后显示目录。此前同尺寸测量中文字墨 x=1864–2087、y=27–50，墨迹中心 x=1975.5，右栏几何中心 x=1974.5 | 同版本专用 Otty 窗也随手工标签名更新标题；两端均有这个行为。原窗显示「Otty」是特定帧，不据此判差距 | 对齐到 Otty | [Otty 标题](~/Library/Caches/jolin/parity/otty-terminal-title.png)；记录 22 |
| 终端内边距、行高与中文宽度 | 第一个可见墨点 x=832，比终端左缘多 18 px。基线间距 35 px；拉丁字推进约 15.6 px，常见中文一字约 31.2 px。字面实际宽度与占用格数分开看 | 更新前正式版正文距分栏约 30 px（15 pt），基线相距 36 px。02:39 版同一前缀的三行 y=127/162/197，行高 35 px。现版首字 x=832，距右栏底色边界 18 px，与 Otty 相同 | Otty 原版公开配置读数为 JetBrains Mono、13 pt、Paper；左栏配置 406 pt 刚好对应此图 812 px。字体名称和字号来自配置，字格和行距来自截图 | 对齐到 Otty | [中英文样本](~/Library/Caches/jolin/parity/otty-terminal-text.png)；记录 45、69 |
| 中文看起来是否被拉开 | 同一字节样本中，量「你好」之间的无深色墨迹区宽 9 px，「世界」之间也是 9 px。两个「你好」字的字墨宽均为 23 px | 同样本、同屏幕、同窗口尺寸。「你好」间是 3 px，「世界」间是 1 px；「你好」两个字字墨各宽 28 px | 这四个汉字在当前 Jolin 中显得更紧，单个字形更宽。两个应用都把一个常见汉字安排在约两个拉丁字符格里。像素阈值取 RGB 三通道最大值 <150 | 对齐到 Otty | [Otty 原字](~/Library/Caches/jolin/parity/otty-cjk-chinese.png) · [Jolin 原字](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/cjk-simplified-traditional.png) · [字墨坐标](~/Library/Caches/jolin/parity/cjk-ink-measurement.json) |
| 底色、前景、光标与选区 | 侧栏大色块 #F5F4F0，终端背景 #FCFBF9，文字和光标 #1A1A1A。三帧可见 16×35 px 的实心块。静态帧无法判定闪烁；选区色另测 | 正式版侧栏 #F5F4F0，终端背景 #FCFBF9，实际选区 #DBE2DB。光标聚焦为 15×36 px 实心 #1A1A1A；⌘F 转移焦点后同一格变为 2 px 线宽的空心框 | 按实际颜色和字格对照 | 对齐到 Otty | [光标裁图](~/Library/Caches/jolin/parity/otty-terminal-cursor.png)；[终端颜色应答](otty-jo-evidence/terminal-query-comparison.json) |
| 组和终端行文字 | 原版双组 PNG 中，静止组名的字芯主色约 #C0BEB6；悬停该组普通行后组名变为 #1A1A1A。空闲行字芯约 #8C8A81，悬停行底约 #EBEAE5。组头和首行文字从 x≈37 起，首组墨迹高约 21 px；准确字号未读取 | 第一组有组名。组名墨迹高度约 18 px，配置为 12 CSS px、600 字重；行标题为 13 CSS px。样例 B 已选，字芯 #1A1A1A；A 未选，标题为灰色 | 正文行和组名使用不同颜色和字号。Otty 的组头字号没有数值回读，保留墨迹高度 | 对齐到 Otty | [Jolin 组和两行](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/same-size-normal-group.png) · [对应样式](../web/style.css#L71) |
| 分隔线，空白或带字 | 同版本专用窗在行右键插入，空线落在该行下方；设文字后，灰字靠左。双击文字可改名，菜单删除后线和文字一起消失、下一行上移 | 空线为两条细线，命名后标题居中，两边细线缩短，删除恢复两行相邻。最新版线条本身厚 2 px（1 pt） | 有字时 Otty 标题靠左，Jolin 在中间 | 对齐到 Otty | [Otty 操作记录](~/Library/Caches/jolin/parity/otty-daily-ops.md) · [Jolin 空线](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/same-size-divider-blank.png) · [Jolin 有字](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/same-size-divider-labelled.png) |
| 行状态与结束显示 | 在同版本专窗固定选中 B 组，实点 A 行「标记标签页」的三个状态。处理中显示带亮弧的环，失败为带感叹号的实心三角，未读为约 16×16 px 的实心圆。样本是 Nord 主题的手动标记，未外推 Paper 色值或 Agent 自动触发 | 手动「标为未读」产生右侧实心绿点，约 8 pt。正式版上一轮真实等待中的 Codex 有橙点；用 `--rm` 创建的测试子进程退出后整行消失。普通退出和出错的同状态双端截图仍缺 | 手动未读、真实等待、指定自动移除是三种不同触发，不能从一种推断另一种 | 对齐到 Otty | [Otty 处理中](~/Library/Caches/jolin/parity/otty-row-mark-proc.png) · [Otty 失败](~/Library/Caches/jolin/parity/otty-row-mark-fail.png) · [Otty 未读](~/Library/Caches/jolin/parity/otty-row-mark-unread.png) · [Jolin 手动未读](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/same-size-unread.png)；记录 20、26、79 |
| 行上的 AI 标签、原位改名、手机入口 | 作为桌面布局参照 | 按需求保留 AI 标签在标题与状态点之间，保留点击标题原位改名和手机入口 | 三项均有明确的保留口径 | 保留 Jolin（用户已指定） | [交接约定](otty-jo-brief.md) |

上一版同尺寸截图中，Jolin 右侧首字比 Otty 远离分栏约 6 pt。2026-11-29 02:14 收到前端已改内边距和行高的通知，以下旧数作为复测基线。用户现有 Otty 和 Jolin 新客户端的侧栏均为 406 pt。两边侧栏和终端两块大面积底色相同。旧版 Jolin 的常显底栏已在 02:39 版移除。右侧标题仍居中显示选中会话名。Otty 这张原版 QA 窗居中显示「Otty」，采集该帧时底栏为空；有具体动作或指针移入时另记。[Otty 全窗](~/Library/Caches/jolin/parity/otty-qa-overview-mini.jpg) · [Jolin 同尺寸全窗（已遮盖其他行）](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/layout-same-size-redacted.png)

### 仍值得改的两列差异

| 场景 | Jolin 当前差异 | 在两列布局内的验收办法 |
| --- | --- | --- |
| 悬停未选中行 | 03:53 更新后，Jolin 未选中的标题随悬停加深，状态换成 ×，旧版灰字差异已消除。02:39 的 406 pt 样本中，Otty 组＋和行×曾比 Jolin 靠右约 6 pt、4 pt，03:53 版未重测水平距离。 | 保持另一个会话选中，在同一行比较移入前后。[Otty 两组](~/Library/Caches/jolin/parity/otty-original-hover-controls.png) · [Jolin 常态](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/unselected-approve-idle.png) · [Jolin 悬停](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/unselected-approve-hover.png) |
| 子程序退出后找到原会话 | 父 shell 已回 A，原行仍显示在子程序的 Work 组。新版 ⌘T 已在正确的 A 新建。 | 在 A 启动 B 的子程序再退出，检查旧行分组、悬停目录与父 shell 的 pwd 三者一致。 |
| 找回在哪个会话看过一段输出 | Otty 在一个窗口的两个标签找到了三处正文。Jolin 的 ⌘F 限于当前终端，⇧⌘O 按会话信息筛选。 | 在两个无关标题的 shell 输出同一标记，从第三个 shell 查词，逐条跳到对应会话和正文。见记录 03、04。 |
| 读屏与只读保护 | Otty 的辅助功能文本区能读出终端行，且能启用只读以拦截键入。Jolin 此前渲染出的测试文本没有出现在 Terminal input 的值里，桌面菜单中也没找到只读开关。 | 同一段英文及中文输出分别核验可访问文本、只读下的输入回执。见记录 02、09。 |
| 复制或留存有颜色的输出 | 两边都能复制纯文本。Otty 还能复制富文本或 ANSI 颜色，分别导出滚屏或选区；Jolin 已测的桌面入口缺少这些选项。 | 用两行有色样本分别核对剪贴板类型、ANSI 控制码和导出文件的首尾。见记录 10、11、64。 |
| 字形与终端输入 | 同一段中文在 Jolin 字墨偏宽、空隙偏窄。既有同文样本另显示组合 emoji、双向文字、部分 Nerd Font 图标和编程连字有差异。⇧↩ 在普通前台接收器上的字节也不同。 | 对照相同文本、字体和窗口尺寸，保留复制出的原字符；另在两个前台程序的同一输入状态测试 ⇧↩。见记录 45、46、52–54、56 与第 2 节。 |
| 组织较多会话 | Otty 行菜单可设置前缀，批量关闭其他或下方标签；Jolin 普通行菜单没有对应项。Otty 可拖动会话跨组并保留 shell 目录；Jolin 的拖动仅限同组。Otty 的有字分隔线靠左，插在所选行下方；Jolin 标题居中，插在上方。 | 在同一组三行验证选定行、分隔线位置、批量关闭范围。保留 Jolin 的标题原位改名。 |

⌘J 的用途由产品取舍。Otty 调出跨类型搜索，Jolin 直接跳到待处理的 Agent。首组、用户现有侧栏宽度、行距、终端内边距、忙时二次关闭和关闭后恢复已经分别复核。上述既有实测若来自更新前，正文保留记录号。

## 2. 操作

| 操作 | Otty 怎么触发、结果 | Jolin 怎么触发、结果 | 差异 | 建议 | 证据 |
| --- | --- | --- | --- | --- | --- |
| 新建当前目录、指定目录的 shell | 文件菜单可新建窗口；新窗中运行 pwd、读取样本成功。⌘T 绑定「新建标签页」 | 在普通测试 shell 按 ⌘T 建同目录会话。旧版左下「＋ 新建」可填写目录，新版入口已移至顶栏；组旁＋立即进本组目录 | 自选目录与继承当前目录分别成立。子程序退出后的旧问题与修复见第 3 节 | 对齐到 Otty | 记录 01、05、19 |
| 运行中关闭，重新打开刚关的标签 | 普通测试行运行 sleep 时 ⌘W 出现 Close Tab?，取消后进程仍在，确认后消失。⇧⌘T 恢复 cwd 和手工标题；此前普通 shell 样本保留输出，raw 接收器样本没找到关闭前的标记 | 02:39 后关掉普通 shell 再按 ⇧⌘T，回到原目录和手工标题。新 shell 尚未输入前已显示关闭前专用输出和另外三行。真实 Claude 恢复对话后，新进程带 --resume，能继续应答仅存在于上轮的标记 | 纯文本输出与真实 Agent 对话均通过。Jolin 的早一版仅恢复标题和目录，本轮已取代该旧结果 | 保留 Jolin（两个恢复场景均有前后证据） | [恢复后未输入的 shell](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-reopen-restored-before-input.png) · [真实 Agent 续答](~/Library/Caches/jolin/parity/jolin-agent-reopen-7766/after-continue.png) · [Agent 独立核验](~/Library/Caches/jolin/parity/jolin-agent-reopen-7766/verification.json) |
| 上一个、下一个、数字切换 | 同版本独立普通 shell 的 9 个测试标签：⌘1 至 ⌘9 每个都切到了相应行。第 5 行按 ⌃Tab、⌃⇧Tab 都停在第 5 行；⇧⌘] 到第 6 行，⇧⌘[ 回到第 5 行 | 7766 用 ⌘3/⌘5 命中对应测试行；⌃Tab 切至相邻行，⇧⌃Tab 切回，均回读右侧标题 | 两端的 ⇧⌘[ ] 都有相邻切换行为。⌃Tab 在这次 Otty 独立窗口没有切换，在 Jolin 会切换。Jolin 数字键已抽验 3 和 5 | 对齐到 Otty | 记录 27、63；[Otty 菜单](~/Library/Caches/jolin/parity/otty-menus.tsv:243) |
| 未读与定位 | 同版本独立终端：无未读时 ⇧⌘U 留在第 5 行；在第 3 行把第 4 行右键标成未读，按 ⇧⌘U 后确实跳到第 4 行。⌘J 弹全类型检索「搜索命令、URL、文件...」；⇧⌘O 弹「搜索标签页、窗口...」，输入 QA-Day-3 并回车切到第 3 行 | ⌘J 与 ⇧⌘U 均跳至实际待处理的测试 Codex；⇧⌘O 按标题、组、Agent、路径匹配，回车后右侧标题切换 | ⌘J 在 Otty 打开跨类型搜索，在 Jolin 直达待处理；⇧⌘O 两端都能定位具体目标 | 对齐到 Otty | 记录 04、27、82；[Otty 菜单](~/Library/Caches/jolin/parity/otty-menus.tsv:189) |
| 改名与清空 | 起始 B，单击 A 标题会切到 A，焦点落在终端。间隔数秒再单击，随后双击该标题，均未弹改名框。行右键「重命名标签页...」可提交；⌘R 在普通 shell 留下一个未提交的 r | 起始 B，单击 A 标题只选中 A；再单击已选 A 标题也未出现改名框。双击该行的空白处出现行内输入框并选中整个标题，Esc 保留旧名。⌘R 同样可原位改名，提交空名恢复自动目录标题 | 两端单击均切换会话；Jolin 另提供双击行与 ⌘R 原位改名 | 保留 Jolin（用户指定保留原位编辑） | [Otty 四帧](~/Library/Caches/jolin/parity/otty-title-click-comparison.png) · [Jolin 单击未选行](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-row-single-inactive-title.png) · [单击已选行](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-row-single-active-title.png) · [双击行空白](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-row-double-blank-rename.png) |
| 设置标签前缀 | 普通测试 shell 先有手动标题；右键「设置前缀...」填 QA-PFX 并确认。侧栏与窗口标题显示为 QA-PFX 加目录自动名，原手动标题未继续出现 | 已展开的 Jolin 普通 shell 行菜单无单独的前缀项，仍可直接原位改标题 | Otty 的前缀作用于自动标题，和手工在旧标题前加字有所区别 | 保留 Jolin（保留指定的原位改名，前缀单列产品取舍） | [Otty 键鼠记录](~/Library/Caches/jolin/parity/otty-daily-ops.md) · [Jolin 新行菜单](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-new-menu.png) |
| 展开组、插入、修改和删除分隔线 | 普通行下方插入空线；分隔符右键依次是「设置文字...」「删除分隔符」。命名、双击再改名、删除后行位回升均已实测 | 点击组名折叠，右侧当前终端不变，再点恢复；右键行选「在上方加分隔线」，双击输入名称，右键分隔线选「删除分隔线」后横线消失 | Jolin 的空线、命名、移除均可操作 | 保留 Jolin（这三个动作已经可用） | 记录 23、24 |
| 拖动排序与跨组拖 | 同版本双组专窗内将第 2 行拖到第 4 行下方，次序变为 1,3,4,2,5；反拖回 1,2,3,4,5。跨组时从 A 拖至 B 组末，A 少一行、B 多一行，原 shell 的 cwd 仍在 A | 同组排序，协作者用前台指针已排成新序。跨组用内置 Computer Use 从 A 标题拖到 B 下半部，源行变浅，释放后仍为 A→A、B→B，两行实际 shell cwd 和保存的顺序字段均未变。正式 7766 提供的 JS 对不同组的 dragover 及 drop 直接返回 | 当前 Jolin 支持同组排序；跨组移动会话的交互有实测和源码双重佐证 | 对齐到 Otty | [Otty 操作](~/Library/Caches/jolin/parity/otty-daily-ops.md) · [Jolin 拖前](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-cross-group-before.png) · [拖后](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-cross-group-after.png) · [实际 cwd 和顺序](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/final-cross-group-local-check.json) · [正式前端的放下判定](../web/app.js#L469) |
| 行右键菜单与悬停 | 同版本普通 shell 行按显示顺序：重命名标签页... → 设置前缀... → 标记标签页 → 当前目录（灰）→ 拷贝路径 → 在访达中显示 → 打开方式 → 关闭标签页 → 关闭其他标签页 → 关闭下方标签页 → 移动 → 分组方式 → 复制标签页 → Split → 插入分隔符 → About this Tab | 02:39 版专用前端退出重开后，普通 shell 行菜单依次为 重命名 → 标为未读 → 当前目录（只读）→ 复制路径 → 在 Finder 中显示 → 用 VS Code 打开 → 用 Cursor 打开 → 用 Xcode 打开 → 关闭 → 分叉会话（灰）→ 复制会话 ID（灰）→ 在上方加分隔线 | 路径、打开方式和关闭的相对顺序已对齐。Jolin 的外部应用平铺，分叉及复制 ID 是 Agent 相关项；Otty 另有前缀与批量关闭 | 对齐到 Otty | [Otty 菜单原文](~/Library/Caches/jolin/parity/otty-daily-ops.md) · [新版 Jolin 菜单](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-new-menu.png) |
| 手动标未读 | 同版本终端测试窗，右键非当前的第 4 项选「标记标签页 → 未读」，留在第 3 行；⇧⌘U 后跳至第 4 行 | 右键非当前行选「标为未读」，出现绿点且计数 +1；点击该行后计数 −1 | Jolin 已验证完整往返 | 保留 Jolin（已验证标记与消除） | 记录 26 |
| 选择与复制 | 同版本专用窗中双击 QA_DAILY_KNOWN_HOME，剪贴板匹配 0 次；随后 ⌘C 精确匹配 1 次。原版设置也为 copy-on-select=false | 正式版双击选词后剪贴板仍为预置哨兵，⌘C 后变为选中的词。两次测试均恢复剪贴板 | 双击只选择，⌘C 才复制 | 保留 Jolin（当前行为一致） | [Otty 操作记录](~/Library/Caches/jolin/parity/otty-daily-ops.md) · [Jolin 剪贴板观察](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/observations.json) |
| 终端正文右键 | 同版本专用窗空选区正文右键依次为 Copy（灰）、Paste、Copy / Paste as、Composer、Send to Chat...、Select All、Search...、About This Line、Split Pane | 03:53 版正文右键依次是「复制 ⌘C、粘贴 ⌘V、分隔线、全选、查找… ⌘F」。无选区时复制为灰，全选后可点。点查找输入测试词，计数是「第 1/共 2 个」。旧版同一位置曾出现系统 WebKit 菜单。 | 两端常用的复制、粘贴、全选、查找都有入口。Otty 另有复制格式等命令。 | 对齐到 Otty | [新菜单](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/terminal-menu-no-selection.png) · [全选后](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/terminal-menu-after-select-all.png) · [查找两处](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/terminal-menu-find.png) · [旧版菜单](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/terminal-context.png) |
| ⌘K 清屏、⌘F 查找 | 原生菜单为「清屏」「查找…」。查找下一处再返回，计数从 1/3 到 2/3 再回 1/3 | ⌘K 后只剩提示符，切回此会话旧历史又出现；查找栏可用 ⌘G、⇧⌘G、回车、⇧回车双向移动，Esc 关闭 | 清屏与真正清除切回后的滚屏需区分；查找在两边都有可回读的计数 | 对齐到 Otty | 记录 03、29、62 |
| 链接和本地文件 | 同版本专用终端使用独立本机接收器。⌘ 点 URL、无空格文件和 OSC 8 的 QA_LABEL 各收到 1 次；点中文含空格文件的末段，完整文件专属路由收到 0 次 | 先定位再 ⌘ 点，普通地址、折行地址、表格中地址、带别名的 OSC 8 链接及无空格本机文件均得到目标回执；中文含空格路径见第 3 节 | 相同目标需从终端中的可点击正文触发 | 对齐到 Otty | 记录 74、75；[Otty 实际点击回执](~/Library/Caches/jolin/parity/otty-qa-link-receipts.json) · [Jolin 目标回执](otty-jo-evidence/jo-native-links.json) |
| 滚动与侧栏调宽 | 同版本专用窗用指针拖分栏线，原生宽度读数从 406 pt 到 344.5 pt，反拖回 406 pt | 拖动侧栏分隔条后，终端变窄并出现新折行，拖回恢复。⌘↑、⌘↓ 后可见为测试准备的首、尾行号 | 可用实际折行、实际首尾核对 | 对齐到 Otty | 记录 39、40 |
| 普通输入和 Agent 输入 | 同版本专用窗中前台 raw PTY 实收 Esc 为 1b、回车为 0d、⇧回车为 1b 5b 31 33 3b 32 75（CSI 13;2u）。特定 Agent 是否把这些字节作为换行另验 | 普通 PTY 实收 ⇧回车为 LF、回车为 CR。右侧用 ⌘←/→、⌥←/→、删到行首或末均在最终字符串中核对落点。Agent 专用输入另计 | 未把普通 shell 读到的字节外推给 Agent | 对齐到 Otty | 记录 31、32、60、61 |
| 中文输入法选词 | 终端中的中文显示、复制与 UTF-8 字节可独立核对，真实候选提交无可归因的双端结果 | 逐键 n、i 后出现 ni 组合框；空格选词、回车后 PTY 仅收到 U+0020。同一机器用原生文本编辑重复两次，留下 Ni 和空格，也没有提交汉字。人工候选提交待验 | 中文字形或粘贴成功不能证明输入法提交成功 | 保留 Jolin（原生对照也未提交汉字，暂不能判定产品缺陷） | [Jolin 组合态](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-ime-composition.png) · [PTY 结果](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-ime-codepoints.png) · [macOS 原生对照](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/post0239-ime-textedit-control.png) |

**不做**。分屏、文件浏览器与编辑器、Git 面板、Recipe、画中画、内嵌网页浏览器、SIXEL 等图片协议、主题商店均退出本轮修补清单。[范围依据](otty-jo-brief.md)

## 3. Jolin 的 bug

下表保留两项旧问题的复现和修复后结果。02:39 升级后的普通 shell 滚屏与真实 Claude 对话恢复均有正例，见第 2 节。

| 问题 | 复现步骤 | 预期 | 实际 | 证据 |
| --- | --- | --- | --- | --- |
| 中文文件名含空格时，⌘ 点击末段解析出错误路径 | 在测试目录生成两个含不同回环图片的 HTML；先点无空格文件，再点 `QA 带空格.html` 的末段 | 两次分别打开对应文件，两个专用图片路由各收到一次请求 | 无空格文件路由收到 1 次；含空格文件路由 0 次。悬停目标丢失子目录和文件名前半段 | **新版通过。** 用与正式安装包同码的专用前端连接正式 7766，实点中文空格后的文件名末段，独立回环接收器记录正确目标 1 次、无空格对照 1 次、其他 0 次。[新截图](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest-chinese-path.png)；更新前记录 75，[旧计数](otty-jo-evidence/jo-native-links.json) |
| 子程序退出后，⌘T 在过期目录新建 | 从 A 的专用测试 shell 启动工作目录为 B 的子程序，退出子程序，在父 shell 执行 pwd，再按 ⌘T 并在新 shell 执行 pwd | 新会话继承父 shell 此刻的 A | 父 shell 为 A，悬停卡仍显示 B；两次重建的新 shell 都返回 B | **最新版新建目录通过。** 真实测试 agy 从另一个 Work 退出，父 shell 的 pwd 为 A，按 ⌘T 后新 shell 两次 pwd 均为 A。旧行当时仍留在 Work 分组，新行进入正确 A 组。[父 shell](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest-agy-parent-pwd.png) · [新 shell](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/latest-agy-new-pwd.png)；旧记录 80 |

### 正式版重开后的三个回归结果

| 操作 | 重开 7766 后实际结果 | 证据 |
| --- | --- | --- |
| 新建框「打开」 | 填入测试目录和 shell 后点击按钮，新会话可交互，输入命令后得到 QA_NEW_OPEN_OK。 | [对话框](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/new-shell.png) · [新终端](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/new-click-open-terminal.png) |
| 排队框及 ⇧⌘O 输入框的点击焦点 | 在等候中的专用 Codex 会话里点排队字段，读到完整测试草稿后关闭。⇧⌘O 的输入框也能点击并输入，确认后右侧切到目标会话。 | [排队字段](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/queue-typed.png) · [切换框](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/switch-typed.png) |
| 手输命令时的预设高亮 | 在新建框里手输 codex 后改成自定义命令，Codex 按钮出现深色描边和文字。改输自定义命令后，四个预设均无选中描边。 | [codex](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/new-typed-codex.png) · [自定义命令](~/Library/Caches/jolin/parity/jolin-ui-5wj9h55n/new-typed-custom.png) |

### 图标交付

三个方向均由内置 ImageGen 生成。共同提示是 Paper 配色、无文字、透明画布和居中的 macOS 圆角方形；变化的是中央图形，分别为墨色提示符与绿色块光标、并排的侧栏与终端、带绿色折面的纸光标。三张均已导出为 1024×1024 RGBA PNG，并将 16px 版本并排检查。[三案缩略对照](~/Library/Caches/jolin/parity/icon/comparison.png) · [双栏备选](~/Library/Caches/jolin/parity/icon/02-panes.png) · [折纸备选](~/Library/Caches/jolin/parity/icon/03-fold.png)

选用「提示符与绿光标」，因为缩到 16px 仍能分清向右的墨色折角和绿色光标。03:09 交付的透明原稿为 1024×1024，主体约 825×824px。03:12 之后，仓库中的打包输入改为四角不透明的 Paper 铺满版，构建脚本注明由 macOS 裁切圆角。从已安装 Jolin.icns 解出的 1024px 图与当前仓库打包输入的全部 RGBA 像素一致。[选中的透明原稿](~/Library/Caches/jolin/parity/icon/01-prompt.png) · [当前打包输入](../mac/icon.png) · [打包脚本](../mac/build.sh#L12)

## Claude 的交接：侧栏显示逻辑

Claude 显示逻辑已改完。正式后台 7766 已重启（会话前后都是 11 个），正式 App 已在 03:53 重开，加载的就是下面这一版。Claude 已在 7791 测试实例上逐项实测，截图对照的是 Otty 测试窗 34131。

| 改动 | 按 Otty 实测的做法 |
| --- | --- |
| 行尾状态标记 | 等你 = 橙色举手；出错 = 红色警告三角；跑完没看 = 绿点；只剩后台任务 = 浅色转圈；行尾只留排队条数 `+N`，不再写工具名和待办进度 |
| 出错和跑完的标记 | 选中这一行就算看过，标记随即消失，切走也不再出现（Otty 实测相同） |
| 行悬停 | 标题变深，标记换成圆形 `×`；`×` 悬停 0.6 秒出现「关闭 ⌘W」提示 |
| 悬停卡片 | 停 1.8 秒出现深色卡片：标题；Agent 正在跑或等你批准的命令（`$ 命令`），否则它最后一句回复；普通终端最后两行（与 Otty 一样用正文字体）；目录。内容只在悬停时现读，不落盘 |
| 顶栏按钮提示 | 深色提示框加键帽：新建会话 ⌘T、选目录和 AI 新建 ⌘N、切换侧栏 ⇧⌘L 等；组旁 `+` 的提示是该组目录 |
| 铃铛 = 收件箱 | 有等你或没看的会话时铃铛带蓝点。点开后列表换成「继续」（Agent 会话）、「今天」「更早」（其他终端）三段，可折叠且记住；每项多一两行它在做什么，等批准的命令写成「批准：$ …」；点一项切过去，再点铃铛回到列表。收件箱打开时，不悬停也留着铃铛 |
| 收件箱图标与颜色 | Claude 用星形，其他用实心提示符；标题 #42413e，说明行 #8c8a81，目录行 #a7a59c，均取自 Otty 截图 |

没做：Otty 收件箱右上角的「标签分组与排序」按钮（Jolin 没有按日期分组、按更新时间排序这些选项）。

请 Codex 在 7766 上复测这些项，复测完关闭自己开的测试窗口和 App 副本，再在文末写完成标记。

Claude 显示逻辑已改完

<a id="desktop-retest-7766"></a>

## 正式 7766 的显示逻辑复测（03:53 更新后）

Codex 内置 Computer Use 操作独立测试窗，窗口连接 `127.0.0.1:7766`。其原生可执行文件的 `__TEXT` 与已安装正式版一致，正式服务返回的 `app.js` 摘要为 `152f996e7d7a`。以下行均为本轮自建，会话的工作、等待批准、失败与完成等输入由本机受控事件产生。[版本核对](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/source.json)

| 操作 | 正式版实际显示 | 证据 |
| --- | --- | --- |
| 同时观察五种状态和队列 | 等批准是橙色举手，失败是红色三角，完成未读是绿点。前台运行是深色转圈，仅后台任务是浅色转圈。前台行有 Bash、待办 1/3 和两条排队消息，行尾只出现 `+2` 和转圈。 | [六条测试行同帧](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/state-before.png) · [服务侧状态与队列对照](~/Library/Caches/jolin/parity/jolin-sidebar-0353-service/before-view.json) |
| 移入未选中的行，再停到关闭控件 | 同一个未选中批准行从 Paper 底变成浅灰底，标题由灰变深；橙手换成 ×。另停在 × 上出现深底「关闭」和两个独立键帽 ⌘、W。 | [移入前](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/unselected-approve-idle.png) · [移入后](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/unselected-approve-hover.png) · [关闭提示](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/close-tip-probe.png) |
| 在四种行上停留 | 深色卡都显示标题和目录。运行和待批准的 Agent 分别显示各自的 `$ printf …`，完成行显示最后一句回复；普通 shell 按原顺序显示两行测试输出，字体与终端正文不同。 | [运行](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/card-agent-working.png) · [批准](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/card-agent-approval.png) · [回复](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/card-agent-last-reply.png) · [shell 两行](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/card-shell-two-lines.png) |
| 选中失败、完成行，再切回普通 shell | 直接单击完成行后绿点消失，切回 shell 仍为空；失败行红三角也在切走后保持消失。另一路径有差异：用 ⇧⌘O 短暂切入完成行再离开，绿点仍在，服务也仍报未读。随后普通单击才清掉。待批准行即使已读仍保留橙手。 | [初态](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/state-before.png) · [切走后的失败行](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/error-read-after-leaving.png) · [快速切换后的完成行](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/done-and-fail-after-leaving.png) · [普通单击后再切走](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/done-direct-click-then-left.png) · [服务端转变](~/Library/Caches/jolin/parity/jolin-sidebar-0353-service/read-transitions.jsonl) |
| 停在顶栏按钮和组旁＋ | 三个深色提示分别写「新建会话 ⌘T」「选目录和 AI 新建 ⌘N」「切换侧栏 ⇧⌘L」，快捷键按键帽分开显示。组旁＋显示本测试组的完整目录。 | [顶栏＋](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/top-new-hover.png) · [下拉](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/top-more-hover.png) · [切换侧栏](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/top-side-hover.png) · [组目录](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/group-directory-tip.png) |
| 点铃铛、折叠、离开后再进 | 有待处理时铃铛带蓝点。打开收件箱后可折叠「继续」「今天」「更早」，重新进入保留试过的分组展开状态。点工作条目再回列表，右侧仍是该 Agent。批准项写「批准：$ printf QA35S-approve」。指针移到终端并等待 1.25 秒，打开态铃铛为深色并带浅底，关闭态在本次有待处理时仍见灰铃和蓝点。 | [三个分组](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/inbox-three-sections-collapsed.png) · [再次进入](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/inbox-reopened-memory.png) · [更早展开](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/inbox-older-expanded-header.png) · [更早重进](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/inbox-older-reopened-header.png) · [打开时移出](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/bell-open-away-1250ms.png) · [关闭时移出](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/bell-closed-away-steady.png) |
| 比较收件箱的图标与字色 | Claude 行是星形，普通 shell 是实心提示符。标题和目录的正式样式分别是 #42413e、#a7a59c。说明文字实际引用 #8c8a80，与交接目标 #8c8a81 的蓝色通道相差 1。色值来自与 7766 一致的样式表，图中实测的是渲染外观。 | [Claude 与批准文案](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/inbox-controlled-agents.png) · [普通 shell 与目录](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/inbox-shell-icon-colors.png) |

关闭提示与长悬停卡的正式配置分别为 600 ms、1800 ms。上表截图证实停留后会出现，未测从指针移入到首个显示帧的精确延迟。[提示与卡片定时](../web/app.js#L503) · [收件箱颜色](../web/style.css#L84) · [说明文字取色](../web/style.css#L18)

### 复测后关闭的测试窗口

| 应用 | 实际回收及核验 |
| --- | --- |
| Jolin | 回收 6 条显示状态测试行、1 条键盘测试行，以及正文菜单和普通终端各 1 条，共 9 条。Agent Keys、QA Browser B、03:12 菜单副本、03:53 显示复测副本均已退出。正式版继续运行。02:46 有一条只凭目录无法确认创建者的闲置 shell，保留。[7 条及两份副本](~/Library/Caches/jolin/parity/jolin-sidebar-0353-service/cleanup.json) · [另 2 条及两份副本](~/Library/Caches/jolin/parity/jolin-0353-w5izfyzw/cleanup.json) |
| Chrome、Finder、Cursor、Xcode | Chrome 先核对文件路径并关闭 4 个本机 HTML 测试标签，再关闭只含 7 个回环测试标签的窗口；随后看到的空白 New Tab 保留。Finder 的专用目录窗有两份测试文件，已关闭。Cursor 的空白 Agents 窗关闭后回读为无窗口；Xcode 退出后回读为未运行，首启页没有启动下载。[内置 Computer Use 回读](~/Library/Caches/jolin/parity/desktop-window-cleanup-0353.json) |
| Otty | 三个实例共关闭 22 个测试标签、5 个窗口。安装版从 6 窗 41 标签降到 4 窗 35 标签，32 标签工作窗及两扇归属未明的单标签窗清单一致，混合测试窗只留原有项目行。文件测试副本确认已保存后退出；另一副本从 3 窗 16 标签减到 1 窗 1 标签，保留未提交草稿，原窗口、面板和 shell 进程均经前后核对。[逐项清理记录](~/Library/Caches/jolin/parity/otty-cleanup-0353.json) |

图标按确认选用「提示符与绿光标」，16 px 时折角与光标仍清楚；仓库保留供 macOS 裁切的铺满版，透明原稿与两个备选保存在缓存。[打包图标](../mac/icon.png) · [透明原稿](~/Library/Caches/jolin/parity/icon/01-prompt.png) · [三案对照](~/Library/Caches/jolin/parity/icon/comparison.png)

### Claude 的收尾核对

| 项 | 结论 |
| --- | --- |
| ⇧⌘O 短暂切入后绿点仍在 | 在 7791 测试实例复现：测试窗在前台时，三轮「⇧⌘O 切入 0.3 秒即离开」都清掉了未读。窗口不在前台时 Jolin 按规则不算已读，后台注入按键的测试会出现这种情况，真人按 ⇧⌘O 时窗口总在前台，不改。 |
| 说明文字 #8c8a80 与 #8c8a81 | 共用的次要文字色，差 1 个色阶，不改。 |
| 复测后仍留着的测试现场 | Claude 另外关掉了：正式 Jolin 里 6 个前几轮的测试会话（目录都在 `/private/tmp/otty-jolin-cua-*`、`/private/tmp/jra-*`，内容全是 QA 输出，含一个卡在升级提示的测试 Codex）；Otty 安装版的 3 个单标签测试窗（00:38、00:43、00:56 建，内容是 Git、剪贴板、配置测试输出，00:38 那个就是被注入过假 Claude 状态的 pane）；Otty Daily Native QA 副本（窗里是用户误打进测试 shell 的几句话，截图已存 [备份](~/Library/Caches/jolin/parity/otty-native-qa-user-draft-0420.png)）；测试期间启动的 TextEdit（0 个文档）、DeviceHub、VS Code、Cursor（均无窗口）。正式 Jolin 剩 `~/Projects/jolin` 下 3 个会话，Otty 剩 32 标签主窗。 |

### 按用户实际的 Otty 用法补齐（04:30 之后）

依据只读取证：用户 Otty 主窗 32 个标签的目录与所在组一一对应（没有跨组拖动）；组内手动排序并用分隔线隔开「进行中」「已完成」；很多标签名与程序报的标题不同（靠重命名标状态，没用「设置前缀」）；配置里 `new-tab-position = "after-current"`，默认值是 `auto`，说明是用户自己设的。

| 项 | 处理与实测 |
| --- | --- |
| 新会话位置 | 改成照 after-current：⌘T、＋、⌘N 新建的会话紧跟当前会话；不在同一组时排在它自己那一组的最上面。测试实例里同组时新行紧跟 t13，换目录时进了自己的组。 |
| ⌘J | 改成和 Otty 一样打开搜索框（Jolin 的会话搜索）；跳到等你的会话留在 ⇧⌘U。App 里实按 ⌘J 打开了搜索框。 |
| 重命名标状态 | 真 Claude 改名为「【已完成】…【未沉淀】」后再跑一轮，名字一直保留。 |
| 手机上的收件箱 | 手机布局隐藏了顶栏，原来打不开收件箱；底栏加了「收件箱」按钮，条目放大到列表行的手机尺寸。390×844 触摸模拟下打开、展开「今天」、点进会话都正常。 |
| 真 Codex 的卡片 | 原来一直为空：没审过 hook 时找不到 Codex 的会话记录，Codex 0.153 跑命令用的 `exec` 脚本也不认。改为按 Jolin 记下的会话 id 找记录，并从脚本里取出命令。真 Codex 跑 `sleep 12` 时卡片显示 `$ sleep 12 && echo QA_CODEX_TWO`，结束后显示它的回复。 |
| 悬停延迟 | 网页里量鼠标移入到出现：卡片 1807～1809 ms（3 次），关闭提示 602～603 ms（3 次）。 |
| Persona 兼容 | `scripts/persona-compat.mjs` 在测试 core 上重跑 8 项全部通过；`docs/persona.md` 补全了 Jolin 写的标签。 |
| 新建框填 `cc` | 用户此前报的「填 cc 后会话变灰」：测试 App 里 ⌘N、命令框输入 `cc`（Shell 不再高亮）、点「打开」，新建出 Claude 会话（bypass 模式，即 `cc` 别名），排在当前会话下方。 |
| 子程序退出后的旧行分组（Codex 修补顺序第 2 项） | Agent 在同一个 shell 里正常退出时清掉 `jolin.dir`，这一行回到 shell 所在目录的组；重启恢复出来、还等着续上对话的行不动。实测：A 目录的 shell 用子 shell 在 B 起 Claude，行进 B 组；退出后回到 A 组，`pwd` 为 A。 |
| 分隔线 | 照 Otty：行菜单「插入分隔线」插在这一行下面（组内最后一行置灰）；没文字是一条完整横线（原来中间断开一截），有文字时是左对齐的灰色小标题、没有横线。删除和改文字在分隔线自己的右键菜单里。测试 App 里实点通过。 |
| 不做 | 跨组拖动、收件箱「标签分组与排序」及其按日期分组、按更新时间排序：用户的 Otty 用法里没有，按「不需要的功能不要」不加。⌃Tab 切会话是 Jolin 多出来的，保留。 |

### 11 月 29 日午间：AI 图标、运行中关闭、收起侧栏

| 项 | 处理与实测 |
| --- | --- |
| AI 标识 | 标题后的文字标签换成各自的图标：Claude 的橙色菊花、Codex 的结、agy 的彩色像素 A。用户给了 Codex 和 agy 的参考图，三枚都由 Codex 用 ImageGen 重画，128 px 透明 PNG，[来源说明](~/Library/Caches/jolin/parity/ai-icons/README.md)。行、顶栏、搜索框、收件箱都用它，鼠标停上去显示名字；只看前台程序名，普通 shell 不显示。测试 App 里三种都显示且带名字，空闲 shell 没有。 |
| 运行中关闭 | 照 Otty 的 Close Tab?：程序还在跑时 ⌘W 或 × 先问「关闭会话？终端里还有程序在运行。关闭会话会结束这个程序。」，回车关闭，Esc 或「取消」保留；空闲 shell 直接关。Mac App 用系统提示框（带 App 图标、浅色，和 Otty 一样是独立的框，不用贴在窗口上的 sheet，那种没有图标），浏览器里用排版相同的网页框；手机上没有关闭入口。实测：Esc、取消都保留会话，进程还在；回车关闭后，会话和它的进程都没了；框开着时再按 ⌘W 不会叠第二个；空闲 shell 按 ⌘W 直接关。 |
| 收起侧栏后回不来 | 用户报的：按钮长在侧栏里，侧栏一收就跟着消失，只能靠快捷键放回来。改成收起时这排按钮挪到终端上方的标题栏，紧挨红绿灯，开关一直显示，其他按钮鼠标移上去才出现；窗口拖动区让开这排按钮。浏览器里本来没有标题栏，收起时临时出一条放按钮。实测：App 里在前台用真实鼠标点标题栏的开关，侧栏回来了；浏览器里点开关，收起、放回都正常。 |
| ⌄ 是列表不是对话框 | 用户报的：点 ＋ 旁的 ⌄ 弹出了整个新建框，不符合直觉。Otty 的 ⌄ 提示是「新建标签页选项、分组与排序」（安装包 zh.json 的 `menu.new_tab_more`），是在按钮下方展开的列表。改成在 ⌄ 正下方展开列表：Shell（⌘T）、Claude、Codex、agy，各带图标，点了直接在当前目录开；最后一项「其他目录或命令…」（⌘N）才打开新建框；再点一次 ⌄ 收起。分组与排序 Jolin 没有，不放。Otty 这排按钮是自绘的，无障碍树读不到，用户在用的 Otty 主窗口不去点，所以列表的具体条目没和实物核对。实测：浏览器里列表贴在 ⌄ 下方；四项发出的命令分别是空（shell）、`claude`、`codex`、`agy`，目录都是当前目录，Shell 那一项新建的会话排在当前会话下面；正式 App 里也展开过。 |
| 「重新载入」不刷新 | 部署时发现：页面拿到令牌后会把 `#k=` 从地址里去掉，菜单「重新载入」却是再载入带 `#k=` 的原地址，WebKit 把它当成同页跳转，页面不刷新。改为刷新当前页面，什么都没载入时才重新打开原地址。正式 App 里实测：开着新建框点「重新载入」，框没了。 |
| iOS 上的手机端 | 真 iPhone 按用户说的之后再测；先用 Xcode 的 iOS 27 模拟器（iPhone 18 Pro，Safari 和真机是同一个 WebKit）跑测试实例。本机直连：列表按项目分组，AI 图标手机尺寸，底栏「＋ 新建」「收件箱」「手机」；用 `#s=` 链接进会话，顶栏返回、名字、AI 图标，终端内容、快捷键行、发送框都正常。局域网 https：测试实例临时切 LAN 模式（自己的证书、随机令牌），把证书装进模拟器的信任列表（相当于 README 里在 iPhone 上安装并信任证书），列表和终端都能打开，Mac 上往终端打的一行 2 秒内出现在模拟器里，说明 wss 实时推送也通。打字和点按：Xcode 27 的模拟器界面是 DeviceHub，在里面实点输入框，弹出中文拼音键盘，快捷键行和输入框顶到键盘上方；按键打 nihao、空格选「你好」、点「发送」，终端收到「你好」并执行（zsh 回 command not found）；空输入点一次「发送」只多一个提示符。测试中间出现过一次多余的空提示符，单点发送没有复现，应是模拟硬件键盘时带出的。测完测试实例改回只听本机，删掉测试证书私钥，关掉 DeviceHub，模拟器关机。真 iPhone 本身仍按用户说的之后再测。 |
| Codex 的 Jolin hook | 用户选择删掉。只移除 `~/.codex/hooks.json` 里带 `#jolin-hook` 标记的 8 条（用 Jolin 自己的 `setHooks`，只作用于 Codex），Otty 的 5 条原样保留，而且都在各事件的第一位，位置没变；Claude 的 Jolin hook 不动。备份在 `~/Library/Caches/jolin/parity/codex-hooks.json.bak-1129`。真 Codex 复测：启动时的审核提示从 13 个降到 5 个（只剩 Otty 的）；Jolin 照样认出 Codex，状态空闲 → 运行中 → 完成，悬停卡片显示回复。注意：`jolin install` 或 `jolin hooks on` 会把它们加回来。 |
| 机器重启 | 12:04 重启后，重启前还开着的 t2f 被 core 找回；其余会话在重启前就关了，core 的记录里也没有，不是丢失。 |

<!-- 完成 -->
