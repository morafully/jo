// Jo on the iPhone, as Persona has its app: the page is carried inside the app (jo://app/…), so it opens at once even
// while the Mac sleeps, and only the sessions come over the network, from each machine's jod: the Mac's through the
// relay on the dev box, the dev box's own beside it (jo box). Pairs from `jo pair`'s QR code; `jo app` builds it with
// this Mac's Apple ID, installs it and pairs every machine.
import CryptoKit
import SwiftUI
import VisionKit
import WebKit

let paper = UIColor(red: 0xf4 / 255, green: 0xf2 / 255, blue: 0xed / 255, alpha: 1)
let ink = Color(red: 0x1d / 255, green: 0x1c / 255, blue: 0x1a / 255)

@main
struct JoApp: App {
    @StateObject var fleet = Fleet()

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(paper).ignoresSafeArea()
                if fleet.machines.isEmpty {
                    PairView(fleet: fleet)
                }
                // Every machine's page stays up, connected and saying how it is; the one chosen shows.
                ForEach(fleet.machines) { m in
                    let token = Keychain.token(m.server) ?? ""
                    Page(machine: m, token: token, fleet: fleet)
                        .ignoresSafeArea()
                        .id(m.server + token)
                        .opacity(m.name == fleet.shown ? 1 : 0)
                        .allowsHitTesting(m.name == fleet.shown)
                }
            }
            // The page has no dark colors; a dark status bar would vanish on it.
            .preferredColorScheme(.light)
        }
    }
}

struct Machine: Codable, Identifiable, Equatable {
    var name: String
    var server: String
    var id: String { server }
}

// What a machine's page last said: its title line, how many wait for you, and its rows as it shows them.
struct Said: Codable {
    var text = ""
    var pending = 0
    var sessions: [Row] = []
}

struct Row: Codable {
    var id: String
    var title: String
    var agent: String?
    var group: String?
    var sub: String?
    var cls: String?
    var ind: String?
}

struct Status: Codable {
    var name: String
    var said = Said()

    enum CodingKeys: String, CodingKey { case name, text, pending, sessions }
    init(name: String, said: Said = Said()) { (self.name, self.said) = (name, said) }
    init(from d: Decoder) throws { let c = try d.container(keyedBy: CodingKeys.self); name = try c.decode(String.self, forKey: .name) }
    func encode(to e: Encoder) throws {
        var c = e.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(said.text, forKey: .text)
        try c.encode(said.pending, forKey: .pending)
        try c.encode(said.sessions, forKey: .sessions)
    }
}

// The machines this app shows, each a Jo of its own: the Mac through the relay, the dev box beside it (jo box), as
// Persona's app has its machines. Their addresses in the app's settings, their tokens in the Keychain.
final class Fleet: ObservableObject {
    @Published var machines: [Machine] = []
    @Published var shown: String?
    var said: [String: Status] = [:]
    var pages: [String: WeakWeb] = [:]

    init() {
        let d = UserDefaults.standard
        machines = (d.data(forKey: "machines")).flatMap { try? JSONDecoder().decode([Machine].self, from: $0) } ?? []
        // The one machine from before there were several.
        if machines.isEmpty, let s = d.string(forKey: "server"), let t = Keychain.token("token") {
            Keychain.set(t, for: s)
            machines = [Machine(name: "Mac", server: s)]
        }
        // `jo app` hands them over as it starts the app, so a fresh install comes up with all of them.
        if let j = ProcessInfo.processInfo.environment["JO_MACHINES"], let list = try? JSONDecoder().decode([[String: String]].self, from: Data(j.utf8)) {
            machines = []
            for m in list { if let n = m["name"], let l = m["link"] { _ = take(l, name: n) } }
        }
        shown = d.string(forKey: "shown").flatMap { n in machines.contains { $0.name == n } ? n : nil } ?? machines.first?.name
        save()
    }

    // A link from `jo pair`, https://<host>:<port>/#k=<token>, as a machine; false when it is not one.
    func take(_ link: String, name: String? = nil) -> Bool {
        guard let u = URL(string: link.trimmingCharacters(in: .whitespacesAndNewlines)), let scheme = u.scheme,
              ["https", "http"].contains(scheme), let host = u.host(percentEncoded: false),
              let k = URLComponents(string: "?" + (u.fragment ?? ""))?.queryItems?.first(where: { $0.name == "k" })?.value, !k.isEmpty
        else { return false }
        let s = "\(scheme)://\(host.contains(":") ? "[\(host)]" : host)" + (u.port.map { ":\($0)" } ?? "")
        Keychain.set(k, for: s)
        if let i = machines.firstIndex(where: { $0.server == s }) {
            if let name { machines[i].name = name }
            objectWillChange.send()
        } else {
            machines.append(Machine(name: name ?? (machines.isEmpty ? "Mac" : host), server: s))
        }
        if shown == nil { shown = machines.first?.name }
        save()
        return true
    }

    // A machine whose jod turned its token down.
    func forget(_ server: String) {
        machines.removeAll { $0.server == server }
        if !machines.contains(where: { $0.name == shown }) { shown = machines.first?.name }
        save()
    }

    func show(_ name: String) {
        shown = name
        UserDefaults.standard.set(name, forKey: "shown")
    }

    // Another machine's row was tapped: its page opens that session.
    func open(_ id: String, on name: String) {
        guard let j = try? JSONEncoder().encode(id), let s = String(data: j, encoding: .utf8) else { return }
        pages[name]?.web?.evaluateJavaScript("window.joOpen && joOpen(\(s))")
    }

    // A page said how its machine is: every page hears how all of them are, to show beside the switch.
    func report(_ st: Status) {
        said[st.name] = st
        let all = machines.map { said[$0.name] ?? Status(name: $0.name) }
        guard let json = try? JSONEncoder().encode(all), let s = String(data: json, encoding: .utf8) else { return }
        for p in pages.values { p.web?.evaluateJavaScript("window.joFleet && joFleet(\(s))") }
    }

    func save() {
        UserDefaults.standard.set(try? JSONEncoder().encode(machines), forKey: "machines")
    }
}

final class WeakWeb {
    weak var web: WKWebView?
    init(_ web: WKWebView) { self.web = web }
}

enum Keychain {
    static func item(_ account: String) -> [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "jo", kSecAttrAccount: account] }

    static func token(_ account: String) -> String? {
        var q = item(account)
        q[kSecReturnData] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func set(_ value: String, for account: String) {
        SecItemDelete(item(account) as CFDictionary)
        var q = item(account)
        q[kSecValueData] = Data(value.utf8)
        q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(q as CFDictionary, nil)
    }
}

// One hand: what to do at the top, the two ways to do it at the bottom, under the thumb.
struct PairView: View {
    @ObservedObject var fleet: Fleet
    @State var scanning = false
    @State var wrong: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Jo").font(.system(size: 44, weight: .bold)).foregroundStyle(ink)
            Text("在 Mac 上运行 jo pair，扫它给的二维码；或者复制配对链接，回来点“粘贴”。").foregroundStyle(.secondary)
            if let wrong { Text(wrong).foregroundStyle(.red) }
            Spacer()
            Button { scanning = true } label: {
                Label("扫码配对", systemImage: "qrcode.viewfinder").font(.headline).frame(maxWidth: .infinity, minHeight: 52)
            }
            .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).tint(ink)
            PasteButton(payloadType: String.self) { got in
                DispatchQueue.main.async { wrong = got.first.map { fleet.take($0) ? nil : "这不是 Jo 的配对链接" } ?? "剪贴板里没有链接" }
            }
            .buttonBorderShape(.capsule).tint(ink).frame(maxWidth: .infinity)
        }
        .padding(.horizontal, 24).padding(.top, 40).padding(.bottom, 24)
        .sheet(isPresented: $scanning) {
            Scanner { code in
                scanning = false
                wrong = fleet.take(code) ? nil : "这不是 Jo 的配对链接"
            }
            .ignoresSafeArea()
        }
    }
}

struct Scanner: UIViewControllerRepresentable {
    let found: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let v = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
        v.delegate = context.coordinator
        return v
    }

    // The camera starts once the scanner is on screen.
    func updateUIViewController(_ v: DataScannerViewController, context: Context) {
        DispatchQueue.main.async { if !v.isScanning { try? v.startScanning() } }
    }

    func makeCoordinator() -> Coordinator { Coordinator(found: found) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let found: (String) -> Void
        var done = false
        init(found: @escaping (String) -> Void) { self.found = found }

        func dataScanner(_ s: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let b) in items {
                guard !done, let v = b.payloadStringValue else { continue }
                done = true
                found(v)
            }
        }
    }
}

// One machine's page from inside the app, talking to its jod. The token goes in as #k=, as a browser gets it from the QR
// code. Each machine keeps its own storage: the pages share the app's origin, and their sessions' ids overlap.
struct Page: UIViewRepresentable {
    let machine: Machine
    let token: String
    let fleet: Fleet

    func makeCoordinator() -> Coordinator { Coordinator(start: URL(string: "jo://app/#k=\(token)")!, machine: machine, fleet: fleet) }

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = WKWebsiteDataStore(forIdentifier: storeId(machine.server))
        cfg.setURLSchemeHandler(Bundled(), forURLScheme: "jo")
        let json = { (s: String) in String(data: try! JSONEncoder().encode(s), encoding: .utf8)! }
        let js = "window.joServer = \(json(machine.server)); window.joMachine = \(json(machine.name));"
        cfg.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        for name in ["joPair", "joStatus", "joSwitch"] { cfg.userContentController.add(context.coordinator, name: name) }
        let web = WKWebView(frame: .zero, configuration: cfg)
        fleet.pages[machine.name] = WeakWeb(web)
        web.isOpaque = false
        web.backgroundColor = paper
        web.scrollView.backgroundColor = paper
        // The page keeps out of the notch and the home bar itself (viewport-fit=cover), as on the Home Screen.
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.isInspectable = true
        hideFormBar(web)
        web.load(URLRequest(url: context.coordinator.start))
        return web
    }

    // The bar over the keyboard (^ ∨ ✓) is for web forms; Jo's input has its own send key, and the bar would sit
    // between it and the keyboard. WebKit has no switch for it: its content view becomes a subclass without one.
    func hideFormBar(_ web: WKWebView) {
        guard let content = web.scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContentView") }),
              let base = object_getClass(content) else { return }
        let name = "JoBarless" + NSStringFromClass(base)
        let cls: AnyClass = NSClassFromString(name) ?? {
            let sub: AnyClass = objc_allocateClassPair(base, name, 0)!
            let none: @convention(block) (AnyObject) -> UIView? = { _ in nil }
            class_addMethod(sub, #selector(getter: UIResponder.inputAccessoryView), imp_implementationWithBlock(none), "@@:")
            objc_registerClassPair(sub)
            return sub
        }()
        object_setClass(content, cls)
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    // The same storage for the same machine at every launch.
    func storeId(_ server: String) -> UUID {
        let h = Array(SHA256.hash(data: Data(server.utf8)))
        return UUID(uuid: (h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8], h[9], h[10], h[11], h[12], h[13], h[14], h[15]))
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        let start: URL
        let machine: Machine
        let fleet: Fleet
        init(start: URL, machine: Machine, fleet: Fleet) { (self.start, self.machine, self.fleet) = (start, machine, fleet) }

        // joPair: jod turned the token down, so the machine goes. joStatus: how the machine is. joSwitch: show another.
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            switch m.name {
            case "joPair": fleet.forget(machine.server)
            case "joSwitch":
                if let name = m.body as? String { fleet.show(name) }
                if let b = m.body as? [String: Any], let name = b["name"] as? String {
                    fleet.show(name)
                    if let id = b["open"] as? String { fleet.open(id, on: name) }
                }
            default:
                guard let j = m.body as? String, let said = try? JSONDecoder().decode(Said.self, from: Data(j.utf8)) else { return }
                fleet.report(Status(name: machine.name, said: said))
            }
        }

        // A link out of Jo opens in Safari.
        func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let u = a.request.url, ["http", "https"].contains(u.scheme ?? "") else { return decisionHandler(.allow) }
            UIApplication.shared.open(u)
            decisionHandler(.cancel)
        }

        func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let u = a.request.url { UIApplication.shared.open(u) }
            return nil
        }

        // iOS ends a page's process now and then while the app is away, which would leave an empty view.
        func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.load(URLRequest(url: start)) }
    }
}

// jo://app/<path> from the app's web folder: the page `jo app` gathered from web/ and node_modules.
final class Bundled: NSObject, WKURLSchemeHandler {
    let root = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL
    static let types = [
        "html": "text/html", "js": "text/javascript", "mjs": "text/javascript", "css": "text/css", "png": "image/png",
        "svg": "image/svg+xml", "woff2": "font/woff2", "webmanifest": "application/manifest+json",
    ]

    func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let file = root.appendingPathComponent(url.path == "/" ? "index.html" : String(url.path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!)
            return task.didFinish()
        }
        let type = Self.types[file.pathExtension] ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Content-Length": "\(data.count)"])!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {}
}
