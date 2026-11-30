// Jo.app: a window around the local Jo page. No title bar; the traffic lights sit over the list,
// as in Otty. The page tells this shell where its empty top strips are (for dragging the window) and
// how many sessions wait on you (for the Dock badge).
import Cocoa
import WebKit

struct Config {
    var port = 7766
    var token = ""

    static func load() -> Config {
        var c = Config()
        let dir = ProcessInfo.processInfo.environment["JO_CONFIG_DIR"]
            ?? (NSHomeDirectory() as NSString).appendingPathComponent(".config/jo")
        let file = (dir as NSString).appendingPathComponent("config.json")
        if let data = FileManager.default.contents(atPath: file),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            if let p = obj["port"] as? Int { c.port = p }
            if let t = obj["token"] as? String { c.token = t }
        }
        return c
    }
}

// Empty strips at the top of the page that move the window; everything else goes to the page.
final class DragView: NSView {
    var strips: [NSRect] = []

    override func hitTest(_ point: NSPoint) -> NSView? {
        let p = convert(point, from: superview)
        return strips.contains(where: { $0.contains(p) }) ? self : nil
    }

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { window?.zoom(nil) } else { window?.performDrag(with: event) }
    }

    override var isFlipped: Bool { true }
}

// Files dragged in from Finder go to the terminal as their own paths, quoted for a shell, rather than
// as copies the page uploads. Other drags (the list's own rows, an image from a browser) stay the page's.
final class WebView: WKWebView {
    func files(_ info: NSDraggingInfo) -> [URL] {
        info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
    }

    override func draggingEntered(_ info: NSDraggingInfo) -> NSDragOperation {
        files(info).isEmpty ? super.draggingEntered(info) : .copy
    }

    override func draggingUpdated(_ info: NSDraggingInfo) -> NSDragOperation {
        files(info).isEmpty ? super.draggingUpdated(info) : .copy
    }

    override func performDragOperation(_ info: NSDraggingInfo) -> Bool {
        let urls = files(info)
        if urls.isEmpty { return super.performDragOperation(info) }
        let text = urls.map { shellQuoted($0.path) }.joined(separator: " ") + " "
        let p = convert(info.draggingLocation, from: nil)
        let args: [Any] = [text, p.x, isFlipped ? p.y : bounds.height - p.y]
        if let data = try? JSONSerialization.data(withJSONObject: args), let json = String(data: data, encoding: .utf8) {
            evaluateJavaScript("window.joPaste?.(...\(json))")
        }
        return true
    }

    override func concludeDragOperation(_ info: NSDraggingInfo?) {
        if let info, !files(info).isEmpty { return }
        super.concludeDragOperation(info)
    }
}

// A backslash before anything a shell reads specially, as Terminal does for a dropped file.
func shellQuoted(_ path: String) -> String {
    var out = ""
    for ch in path {
        if ch.isASCII && !(ch.isLetter || ch.isNumber || "/._-+,:@%^=".contains(ch)) { out.append("\\") }
        out.append(ch)
    }
    return out
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var web: WKWebView!
    let drag = DragView()
    var config = Config.load()
    var retry: Timer?

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        // Jo Light is a light theme: the alerts and menus are light too, as Otty's are with its light themes.
        NSApp.appearance = NSAppearance(named: .aqua)
        let wk = WKWebViewConfiguration()
        wk.userContentController.add(self, name: "jo")
        wk.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "joAsk")
        wk.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "joMenu")
        wk.preferences.setValue(true, forKey: "developerExtrasEnabled")
        web = WebView(frame: .zero, configuration: wk)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.title = "Jo"
        window.backgroundColor = NSColor(red: 0xf4 / 255, green: 0xf2 / 255, blue: 0xed / 255, alpha: 1)
        window.minSize = NSSize(width: 480, height: 320)
        window.center()
        window.setFrameAutosaveName("JoMain")
        let root = NSView()
        window.contentView = root
        for v in [web!, drag] as [NSView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(v)
            NSLayoutConstraint.activate([
                v.leadingAnchor.constraint(equalTo: root.leadingAnchor),
                v.trailingAnchor.constraint(equalTo: root.trailingAnchor),
                v.topAnchor.constraint(equalTo: root.topAnchor),
                v.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            ])
        }
        window.makeKeyAndOrderFront(nil)
        load()
        NSApp.activate(ignoringOtherApps: true)
    }

    func load() {
        config = Config.load()
        let url = URL(string: "http://127.0.0.1:\(config.port)/#k=\(config.token)")!
        web.load(URLRequest(url: url))
    }

    // The service is a LaunchAgent; if the page is not there yet, nudge it and try again.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let uid = getuid()
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        p.arguments = ["kickstart", "gui/\(uid)/dev.jo.daemon"]
        try? p.run()
        webView.loadHTMLString(
            "<body style='font:13px -apple-system;color:#8c8a80;background:#f5f4f0;display:grid;place-items:center;height:90vh'>等 Jo 的服务启动…（jo status 看状态）</body>",
            baseURL: nil)
        retry?.invalidate()
        retry = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: false) { [weak self] _ in self?.load() }
    }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any] else { return }
        if let badge = m["badge"] as? String { NSApp.dockTile.badgeLabel = badge.isEmpty ? nil : badge }
        if let strips = m["strips"] as? [[Double]] {
            drag.strips = strips.compactMap { $0.count == 4 ? NSRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) : nil }
        }
        if let o = m["open"] as? [String: Any], let path = o["path"] as? String {
            open(path, app: o["app"] as? String, reveal: o["reveal"] as? Bool ?? false)
        }
        // {paste: true}: the terminal menu's 粘贴, sent as ⌘V sends it, so an image on the clipboard works too.
        if m["paste"] != nil { NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: nil) }
    }

    // joAsk {title, text, ok, cancel, input?}: a question as Otty asks it, the system alert standing on its own with
    // the app's icon (a sheet would leave the icon out); Return takes ok, Esc cancel. Answers true for ok; with
    // input {value, placeholder}, a line to fill in, and the answer is its text, or nil for cancel.
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let m = message.body as? [String: Any] else { return replyHandler(nil, nil) }
        if message.name == "joMenu" { return showMenu(m, reply: replyHandler) }
        let alert = NSAlert()
        alert.messageText = m["title"] as? String ?? ""
        alert.informativeText = m["text"] as? String ?? ""
        alert.addButton(withTitle: m["ok"] as? String ?? "好")
        alert.addButton(withTitle: m["cancel"] as? String ?? "取消").keyEquivalent = "\u{1b}"
        // Up at once: the alert is drawn some 50 ms after the click, and the system's zoom-in only delays it.
        alert.window.animationBehavior = .none
        guard let input = m["input"] as? [String: Any] else {
            return DispatchQueue.main.async { replyHandler(alert.runModal() == .alertFirstButtonReturn, nil) }
        }
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        field.stringValue = input["value"] as? String ?? ""
        field.placeholderString = input["placeholder"] as? String
        alert.accessoryView = field
        // Laid out first: runModal's own layout hands the first responder back to the panel, and the field is never
        // edited, so it shows no caret. Laid out here, the field keeps it, its text selected as in the page.
        alert.layout()
        alert.window.initialFirstResponder = field
        DispatchQueue.main.async { replyHandler(alert.runModal() == .alertFirstButtonReturn ? field.stringValue : nil, nil) }
    }

    // joMenu {x, y, items}: the page's menu as the Mac draws its own, as Otty's are, at (x, y) in the page. An item
    // is {title, id?, disabled?, key?, checked?, file?, app?, sub?} or {sep: true}: `key` is shown as "⌘W" is, `file`
    // and `app` (a bundle id) lend it their Finder icon. Answers the id of the item taken, or nil. Each answer goes to
    // the page's question for that menu: a menu still up when the next is asked for closes unanswered.
    var shown: (menu: NSMenu, reply: (Any?, String?) -> Void)?

    func showMenu(_ m: [String: Any], reply: @escaping (Any?, String?) -> Void) {
        if let old = shown?.menu {
            old.cancelTracking()
            answer(old, nil)
        }
        let menu = NSMenu()
        fill(menu, m["items"] as? [[String: Any]] ?? [])
        shown = (menu, reply)
        let x = m["x"] as? Double ?? 0, y = m["y"] as? Double ?? 0
        let at = NSPoint(x: x, y: web.isFlipped ? y : web.bounds.height - y)
        DispatchQueue.main.async {
            guard self.shown?.menu === menu else { return }
            menu.popUp(positioning: nil, at: at, in: self.web)
            // An item's action may arrive after tracking ends; with none taken by then, the answer is nil.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.answer(menu, nil) }
        }
    }

    @objc func menuPick(_ item: NSMenuItem) {
        var root = item.menu
        while let up = root?.supermenu { root = up }
        if let root { answer(root, item.tag) }
    }

    func answer(_ menu: NSMenu, _ id: Int?) {
        guard let s = shown, s.menu === menu else { return }
        shown = nil
        s.reply(id, nil)
    }

    func fill(_ menu: NSMenu, _ items: [[String: Any]]) {
        menu.autoenablesItems = false
        for m in items {
            if m["sep"] != nil { menu.addItem(.separator()); continue }
            let item = NSMenuItem(title: m["title"] as? String ?? "", action: nil, keyEquivalent: "")
            if let sub = m["sub"] as? [[String: Any]] {
                item.submenu = NSMenu()
                fill(item.submenu!, sub)
            } else if let id = m["id"] as? Int {
                item.action = #selector(menuPick(_:))
                item.target = self
                item.tag = id
            }
            item.isEnabled = m["disabled"] as? Bool != true && (item.submenu != nil || item.action != nil)
            if m["checked"] as? Bool == true { item.state = .on }
            if let key = m["key"] as? String, let ch = key.last {
                item.keyEquivalent = String(ch).lowercased()
                let mods: [(String, NSEvent.ModifierFlags)] = [("⌘", .command), ("⇧", .shift), ("⌥", .option), ("⌃", .control)]
                item.keyEquivalentModifierMask = mods.reduce(into: []) { flags, mod in if key.contains(mod.0) { flags.insert(mod.1) } }
            }
            let ws = NSWorkspace.shared
            var path = (m["file"] as? String).map { ($0 as NSString).expandingTildeInPath }
            if let app = m["app"] as? String { path = ws.urlForApplication(withBundleIdentifier: app)?.path }
            if let path, let icon = ws.icon(forFile: path).copy() as? NSImage {
                icon.size = NSSize(width: 16, height: 16)
                item.image = icon
            }
            menu.addItem(item)
        }
    }

    // {open: {path, app?, reveal?}}: a file or folder shown in Finder, opened with an app (bundle id or
    // name), or with its default app. A path that is not there does nothing.
    func open(_ path: String, app: String?, reveal: Bool) {
        let full = (path as NSString).expandingTildeInPath
        guard full.hasPrefix("/"), FileManager.default.fileExists(atPath: full) else { return }
        let url = URL(fileURLWithPath: full)
        let ws = NSWorkspace.shared
        if reveal { return ws.activateFileViewerSelecting([url]) }
        guard let app else { _ = ws.open(url); return }
        let dirs = ["/Applications", NSHomeDirectory() + "/Applications", "/System/Applications", "/Applications/Utilities"]
        let found = ws.urlForApplication(withBundleIdentifier: app)
            ?? dirs.map { URL(fileURLWithPath: "\($0)/\(app).app") }.first { FileManager.default.fileExists(atPath: $0.path) }
        if let found { ws.open([url], withApplicationAt: found, configuration: NSWorkspace.OpenConfiguration()) }
    }

    // Links open in the browser, not in this window.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let host = url.host, host != "127.0.0.1", action.navigationType == .linkActivated {
            NSWorkspace.shared.open(url)
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    // ⌘T, ⌘N, ⌘W and the other shortcuts belong to the page; the menu keeps only what macOS needs.
    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        let app = NSMenu()
        app.addItem(withTitle: "关于 Jo", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏 Jo", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "重新载入", action: #selector(reload), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "退出 Jo（终端继续运行）", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = app
        main.addItem(appItem)

        let editItem = NSMenuItem()
        let edit = NSMenu(title: "编辑")
        edit.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)

        let winItem = NSMenuItem()
        let win = NSMenu(title: "窗口")
        win.addItem(withTitle: "最小化", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "缩放", action: #selector(NSWindow.zoom(_:)), keyEquivalent: "")
        winItem.submenu = win
        main.addItem(winItem)
        NSApp.mainMenu = main
        NSApp.windowsMenu = win
    }

    // The page drops #k= from its address once it has the token, so loading the first address again would only
    // move to a fragment of the same page: reload what is shown, and load afresh when nothing is.
    @objc func reload() { if web.reload() == nil { load() } }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
