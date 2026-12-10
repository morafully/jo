<div align="center">
  <img src="web/icon.png" alt="Jo" width="120" />
  <h1>Jo</h1>
  <p>An AI terminal that keeps running after you close the window, with the same Claude / Codex sessions on your Mac and your phone.</p>
  <p>English · <a href="README_CN.md">中文</a></p>
  <p>
    <a href="docs/usage.md">Full Usage</a> ·
    <a href="docs/design.md">Design</a> ·
    <a href="docs/mobile.md">Phone</a> ·
    <a href="docs/persona.md">Persona</a>
  </p>
  <img src="https://img.shields.io/badge/platform-macOS-1A1A1A?style=flat-square" alt="macOS">
  <img src="https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square" alt="Node 22+">
  <a href="https://github.com/herdrdev/herdr-core"><img src="https://img.shields.io/badge/runtime-herdr--core-287A3D?style=flat-square" alt="herdr-core"></a>
  <img src="https://img.shields.io/badge/agents-Claude%20%C2%B7%20Codex%20%C2%B7%20agy%20%C2%B7%20TRAE%20%C2%B7%20Doubao-D97757?style=flat-square" alt="Claude · Codex · agy · TRAE · Doubao">
</div>

## Why

Jo is my personal AI terminal. The Mac app and the command are both called Jo (`jo`). The interface follows Otty: a session list grouped by project on the left, one terminal on the right, driven by the command line and shortcuts, with no other panels. The colors are Jo's own light theme, Jo Light.

Using Otty directly had two problems: terminals live and die with the window, and there is no way to use them from a phone. Agent workbenches like Orca are too heavy, full of features I never use. So Jo hands the terminals to [herdr-core](https://github.com/herdrdev/herdr-core) (`hc`) and only adds a thin service, a web page, and a WKWebView shell.

## Features

- **Survives closing the window**: Every program runs inside herdr-core. Close the window or restart Jo and they keep running; after a reboot, terminals come back in their original directories and Claude / Codex / agy / TRAE / Doubao conversations resume automatically
- **Same sessions on Mac and phone**: Open Jo in your phone's browser to get the same list and the same terminals, over Tailscale or LAN HTTPS, paired with a QR code. Added to the Home Screen it is an app; an agent's choices become buttons you tap from the list or the session, and there is an input box that works with any input method, plus common keys
- **Every agent at a glance**: Each title carries a Claude / Codex / agy / TRAE / Doubao icon; the end of the row shows running, waiting for you, error, finished while you were away, resumable after restart, and queued messages. Seeing it once marks it read on every device
- **Never miss what's waiting**: `⌘⇧U` jumps to the session waiting for you; the inbox shows what each session is doing; when you're away from the Mac, Jo sends a Feishu card if an agent needs you or finishes
- **Message queue**: `⌘⇧M` queues a message that is sent when the agent finishes its turn, one at a time, kept across restarts
- **Bring closed sessions back**: `⇧⌘T` reopens the last one in its directory and position, with the agent back in the same conversation; `⌘Y` finds sessions closed in the last 30 days and also searches your other local Claude / Codex conversations
- **Comfortable long input**: `⌃G` opens Claude's whole prompt in a large editor where you can scroll, edit with the mouse, keep dictating, and open `[Image #N]` attachments; `EDITOR` is set to `jo edit`, so `git commit` opens there too
- **Stays awake while working**: While any session is running, Jo keeps the Mac from idle sleep, and lets go 30 seconds after everything stops
- **Hooks you can remove**: Status comes from Jo's own hooks first. Every entry is tagged `#jo-hook`, and `jo hooks off` removes only those, leaving Otty's and your own untouched. Without hooks Jo still works by reading the signals terminals already emit
- **Small, no new protocol**: One Node service with 8 npm dependencies, a page built on xterm.js with no build step. Jo's terminals are plain herdr-core terminals, so `hc` and Persona can see and drive them directly

## Quick Start

Requires macOS. One command installs and opens Jo:

```sh
git clone https://github.com/morafully/jo.git ~/Projects/jo && ~/Projects/jo/install.sh
```

Or click Code › Download ZIP on the repository page, unzip it, and run `sh install.sh` in the folder.

`install.sh` checks for the Xcode Command Line Tools and Node 22+ (installing Node with Homebrew when there is none), installs herdr-core if it is missing, installs dependencies, runs `jo install` (background service that starts at login, `~/Applications/Jo.app`, the `jo` command, agent hooks), and opens Jo. The service runs from this folder, so keep it where it is after installing; if you move it, run `install.sh` again from the new place.

For exactly which files `jo install` touches and how to uninstall, see [Full Usage › 安装](docs/usage.md#安装) (Chinese).

## Usage Guide

| Action | Shortcut |
| :--- | :--- |
| New shell in current directory | `⌘T` |
| New session with directory and AI | `⌘N`, or the `⌄` next to `+` at the top of the sidebar |
| Close | `⌘W` |
| Reopen just closed | `⇧⌘T` |
| Find earlier closed sessions | `⌘Y` |
| Switch sessions | `⌘1…9`, `⌃Tab` / `⌃⇧Tab`, `⌘⇧[` / `⌘⇧]` |
| Find session by name | `⌘J` or `⌘⇧O` |
| Jump to session waiting for you | `⌘⇧U` |
| Queue a message | `⌘⇧M` |
| Rename | `⌘R`, or double-click the row |
| Edit long input in large editor | `⌃G` (`⌘↩` to put back, `Esc` to cancel) |
| Toggle sidebar | `⌘\` or `⌘⇧L` |
| Font size | `⌘=` / `⌘-` / `⌘0` |
| Find | `⌘F` |
| Clear screen | `⌘K` |
| Open link or file | `⌘` + click |

Drag to reorder, context menus, dividers, row markers, and the inbox are covered in [Full Usage](docs/usage.md#用法) (Chinese).

## CLI

```sh
jo ls                     # sessions, status, AI, group, title
jo new claude             # new session running claude here (or codex, agy, traecli, doubao, any command)
jo new --cwd ~/x          # new shell in ~/x
jo new --after t3 claude  # place it right below t3
jo title "In progress…"   # name the current session from inside a Jo terminal
jo status                 # service, herdr-core, remote access, notifications, sleep prevention
jo hooks on|off           # only add / only remove Jo's agent hook entries
jo uninstall              # remove the service and Jo's hooks; terminals are unaffected
```

Agents hand work to each other with `hc` directly (`hc run --bg … / hc send / hc wait`, see `hc --skill`), and those child sessions show up in Jo's list too (marked `↳`).

## On Your Phone

Jo only listens locally by default. To use it from a phone, pick one:

```sh
jo remote tailscale   # recommended: listen on the Tailscale address only, WireGuard encrypted
jo remote lan         # LAN HTTPS (self-signed certificate, port 7767)
jo relay <ssh> <IP>   # off the LAN, as Persona does: a relay on your dev box, the Mac dials out
jo box <ssh>          # the dev box as a second machine, usable while the Mac sleeps
jo app                # the iPhone app: build, install over USB, pair every machine
jo pair               # show a QR code; it contains the access token, keep it private
```

LAN mode needs the certificate installed and trusted on the phone the first time; see [Full Usage › 手机](docs/usage.md#手机) (Chinese). Add it to the Home Screen from Safari and it runs as a full-screen app:
- The list starts with what waits for you, and an agent's question shows its choices right there.
- In a session, a dialog becomes a card of buttons, answered with one tap.
- "Next", at the bottom right under your thumb, jumps to the next session waiting on you.

Design notes and the comparison with Persona are in [Phone](docs/mobile.md) (Chinese). To be called back when you're away, run `jo notify on <feishu-email>`.

## FAQ

- **Is there a Windows or Linux version?** No, the service and the Mac app are macOS-only
- **How is Jo different from Otty?** The interface and shortcuts follow Otty, but terminals are held by herdr-core instead of the window, so they survive closing and restarting, and work from a phone. Otty's splits and "Move Tab to New Window" are not included: Jo has one terminal in one window
- **Does it work without the hooks?** Yes, status falls back to the signals terminals already emit. Use `jo hooks on` / `jo hooks off` to add or remove only the hooks
- **Are sessions still there after a reboot?** Yes. When core restarts, terminals come back in their original directories; `autoResume` is on by default and runs `claude --resume <id>` / `codex resume <id>` / `agy --conversation <id>` there
- **Where are the config and logs?** Config is `~/.config/jo/config.json` (0600), logs are in `~/Library/Logs/jo/daemon.log`; fields are listed in [Full Usage › 配置](docs/usage.md#配置) (Chinese)

## Docs

- [Full Usage](docs/usage.md) - every action, row markers, queue rules, phone and config (Chinese)
- [Design](docs/design.md) - why herdr-core, where status comes from, what's in and out (Chinese)
- [Persona](docs/persona.md) - sharing one herdr-core with Persona (Chinese)

## Development

```
bin/jo.js           CLI and LaunchAgent
server/hc.js        herdr-core client: JSON-RPC, event subscription, framed attach stream
server/agents.js    AI detection, title cleanup, merging hook records with OSC 7501, fallback status, resume and fork commands
server/hooks.js     jo hook: writes Claude / Codex hook events into terminal tags; adds and removes hook entries
server/sessions.js  session list, jo.* tags, auto resume, read state and presence
server/index.js     HTTP / WebSocket, auth, terminal stream relay
server/queue.js     message queue: send the next one when a turn ends
server/awake.js     sleep prevention while sessions run
server/history.js   recently closed sessions, stored in core's jo.closed document
server/edits.js     ⌃G editing: jo edit hands the file to the window showing this terminal
server/notify.js    Feishu notifications
server/tls.js       LAN certificate
server/relay.js     off-LAN relay, both ends (the dev box's and this Mac's); answers for an absent Mac
server/chat.js      a phone's conversation view: turns, pages and steps from the agent's transcript
server/config.js    config
web/                interface (xterm.js, no build step)
mac/                Jo.app (WKWebView shell)
ios/                the iPhone app (WKWebView shell carrying the page; one page per machine)
scripts/persona-compat.mjs  drives core the way Persona does and checks Jo sees the same
```

Run unit tests with `npm test`.

## License

MIT License, see [LICENSE](LICENSE). Jo is an independent project, not affiliated with Otty: the interface takes cues from it, while the code and the Jo Light theme are Jo's own.
