// Project Board for the Mac (D-172): one native window around the hosted board. WKWebView is Safari's own engine, and the
// page keeps the site's origin, so storage, GitHub sync, and the bridge's exact-origin allowlist work as in Safari.
// Generic on purpose: it only loads the public site named in Info.plist (`PBStartURL`), which a fork sets at build time.
// Voice (D-187) lives in VoiceController.swift and VoicePanel/; this file keeps the board window, the menu bar mode, and
// the page's side of voice (`window.projectBoardMac`, the `pbVoice` message handler, `window.__pbVoice`).
import Cocoa
import WebKit

enum Config {
    static let info = Bundle.main.infoDictionary ?? [:]
    static let env = ProcessInfo.processInfo.environment
    static let startURL: URL = {
        let raw = env["PB_START_URL"] ?? info["PBStartURL"] as? String ?? "https://m14520lv.github.io/project-board/"
        guard let url = URL(string: raw) else { fatalError("PBStartURL is not a URL: \(raw)") }
        return url
    }()
    static let helpURL = URL(string: info["PBHelpURL"] as? String ?? "https://github.com/m14520lv/project-board#readme")!
    static let version = info["CFBundleShortVersionString"] as? String ?? "0"
    static let smoke = CommandLine.arguments.contains("--smoke")

    // Test hooks, read only from the environment of a launch from Terminal (never set by Finder or the Dock).
    static let testScript = env["PB_TEST_SCRIPT"]
    static let testOut = env["PB_TEST_OUT"]
    static let testDownloads = env["PB_TEST_DOWNLOADS"]
    static let testStore = env["PB_TEST_STORE"].flatMap(UUID.init(uuidString:))
    static let testNoExternal = env["PB_TEST_NO_EXTERNAL"] == "1"
    /// Plays a scripted voice session (TestMode.swift) instead of using the mic, the bridge, and the board.
    static let voiceScript = env["PB_VOICE_SCRIPT"]
    static var voiceScripted: Bool { voiceScript != nil }
    /// With a script, `PB_VOICE_BRIDGE=live` plays it against the bridge at `PB_BRIDGE_URL` (a test bridge with fakes)
    /// instead of FakeBridge: pairing, status, the accurate pass, and intent are real; Send is never played.
    static let voiceLiveBridge = voiceScripted && env["PB_VOICE_BRIDGE"] == "live"
    /// Starts as a login launch would: menu bar only, no window, board not loaded.
    static let menuBarLaunch = env["PB_MENUBAR"] == "1"
    static var testing: Bool { testScript != nil || smoke || voiceScripted || menuBarLaunch }

    static let bridgeURL = URL(string: env["PB_BRIDGE_URL"] ?? "http://127.0.0.1:47321")!
    /// Voice settings; a scripted run gets a throwaway set so it never touches the person's own.
    static let voiceDefaults: UserDefaults = {
        if voiceScripted || testStore != nil, let d = UserDefaults(suiteName: "pb-voice-test-\(UUID().uuidString)") { return d }
        return .standard
    }()

    /// Set before the page's own scripts run, so the board knows it's inside the Mac app with voice (D-187).
    static var pageFlagScript: String {
        let version = version.replacingOccurrences(of: "\\", with: "").replacingOccurrences(of: "\"", with: "")
        return "Object.defineProperty(window, 'projectBoardMac', { value: Object.freeze({ version: \"\(version)\", voice: true }), "
            + "configurable: false, writable: false });"
    }

    /// The version of the Safari on this Mac, so the page reads this window as Safari (its engine is the same one).
    static let safariVersion: String = {
        let plist = URL(fileURLWithPath: "/Applications/Safari.app/Contents/Info.plist")
        let dict = NSDictionary(contentsOf: plist) as? [String: Any]
        return dict?["CFBundleShortVersionString"] as? String ?? "26.0"
    }()
}

func log(_ line: String) {
    guard Config.testing else { return }
    FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!)
}

/// The app's own pages: same scheme, host, and port as the start URL, under its path.
func inScope(_ url: URL) -> Bool {
    let start = Config.startURL
    guard url.scheme?.lowercased() == start.scheme?.lowercased(),
          url.host?.lowercased() == start.host?.lowercased(),
          url.port == start.port else { return false }
    return url.path.hasPrefix(start.path) || url.path + "/" == start.path
}

/// The bridge's Allow page lives on this Mac's loopback address.
func isLoopback(_ url: URL) -> Bool {
    guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return false }
    return ["127.0.0.1", "localhost", "::1"].contains(url.host?.lowercased() ?? "")
}

func isBlankOrLocal(_ url: URL?) -> Bool {
    guard let url, !url.absoluteString.isEmpty else { return true }
    return ["about", "blob", "data"].contains(url.scheme?.lowercased() ?? "")
}

let ivory = NSColor(name: nil) { appearance in
    appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        ? NSColor(srgbRed: 0x1C / 255, green: 0x1B / 255, blue: 0x19 / 255, alpha: 1)
        : NSColor(srgbRed: 0xFA / 255, green: 0xF9 / 255, blue: 0xF5 / 255, alpha: 1)
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate,
    WKScriptMessageHandler, BoardAccess
{
    var window: NSWindow!
    var webView: WKWebView!
    var popups: [NSWindow: WKWebView] = [:]
    var triedCache = false
    var quitting = false
    var launchedAt = Date()
    var backgroundObservation: NSKeyValueObservation?
    var voice: VoiceController!
    var statusMenu: StatusMenu!
    var script: VoiceScript?
    /// The board page has been asked to load (at launch, or later in menu bar mode).
    var boardRequested = false
    var boardLoaded = false

    func applicationDidFinishLaunching(_ note: Notification) {
        launchedAt = Date()
        NSApp.mainMenu = buildMenu()
        let quiet = LoginItem.launchedAtLogin || Config.menuBarLaunch || Config.voiceScripted
        setUpVoice()
        if Config.voiceScripted { return }

        let config = WKWebViewConfiguration()
        if let id = Config.testStore, #available(macOS 14.0, *) {
            config.websiteDataStore = WKWebsiteDataStore(forIdentifier: id)
        } else {
            config.websiteDataStore = .default()
        }
        config.applicationNameForUserAgent = "Version/\(Config.safariVersion) Safari/605.1.15 ProjectBoardMac/\(Config.version)"
        if let path = Config.testScript, let source = try? String(contentsOfFile: path, encoding: .utf8) {
            config.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
            config.userContentController.add(self, name: "pbTest")
        }
        config.userContentController.addUserScript(WKUserScript(source: Config.pageFlagScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(self, name: "pbVoice")

        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 820), configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.pageZoom = CGFloat(UserDefaults.standard.object(forKey: "PageZoom") as? Double ?? 1)
        if #available(macOS 13.3, *) { webView.isInspectable = UserDefaults.standard.bool(forKey: "Inspectable") }
        webView.isHidden = true  // shown at the first finished load, so the window opens on ivory rather than white

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Project Board"
        window.titlebarAppearsTransparent = true
        window.backgroundColor = ivory
        window.tabbingMode = .disallowed
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 360, height: 480)
        window.contentView = webView
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("ProjectBoardWindow")
        if quiet {
            // Login launch: the menu bar icon only. The board loads when it's opened or voice needs its cards.
            NSApp.setActivationPolicy(.accessory)
            log("menubar: no window")
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
        // The title bar takes the page's own background, so a board set to light or dark in Settings (not following the
        // system) still gets a matching title bar.
        backgroundObservation = webView.observe(\.underPageBackgroundColor) { [weak self] wv, _ in
            if !wv.isHidden { self?.window.backgroundColor = wv.underPageBackgroundColor }
        }

        if !quiet { requestBoard() }
        if Config.smoke {
            DispatchQueue.main.asyncAfter(deadline: .now() + 45) { self.finishSmoke(error: "timed out") }
        }
    }

    func requestBoard() {
        guard !boardRequested else { return }
        boardRequested = true
        load(Config.startURL)
    }

    // MARK: Voice

    func setUpVoice() {
        let bridge: VoiceBridge
        if Config.voiceLiveBridge {
            bridge = BridgeClient(base: Config.bridgeURL, keepsToken: false)
        } else if Config.voiceScripted {
            bridge = FakeBridge()
        } else {
            bridge = BridgeClient(base: Config.bridgeURL)
        }
        voice = VoiceController(bridge: bridge)
        voice.log = { log($0) }
        statusMenu = StatusMenu()
        statusMenu.startVoice = { [weak self] in self?.voice.startFromButton() }
        statusMenu.openBoard = { [weak self] in self?.showMain() }
        statusMenu.openSettings = { [weak self] in self?.voice.openSettings() }
        statusMenu.shortcutTitle = { [weak self] in self?.voice.shortcutTitle ?? "" }
        voice.statusMenu = statusMenu
        if let path = Config.voiceScript {
            NSApp.setActivationPolicy(.accessory)
            script = VoiceScript(path: path, controller: voice, bridge: bridge)
            script?.run()
            return
        }
        voice.board = self
        voice.installShortcut()
        if Config.testing {
            statusMenu.build()
            log("status menu: \(statusMenu.titles.joined(separator: ","))")
        }
    }

    /// The page's cards, for matching to-dos and notes; loads the board first if it isn't yet (menu bar mode).
    func boardCards() async -> [BoardCard] {
        guard await waitForBoardVoice() else { return [] }
        let value = await callPage("return await window.__pbVoice.cards();", [:])
        guard let list = value as? [[String: Any]] else { return [] }
        return list.compactMap { d in
            guard let id = d["id"] as? String, let title = d["title"] as? String else { return nil }
            return BoardCard(id: id, title: title)
        }
    }

    func boardApply(_ action: [String: Any]) async -> (ok: Bool, cardTitle: String?) {
        guard await waitForBoardVoice() else { return (false, nil) }
        let value = await callPage("return await window.__pbVoice.apply(action);", ["action": action]) as? [String: Any]
        return ((value?["ok"] as? Bool) == true || (value?["ok"] as? NSNumber)?.boolValue == true, value?["cardTitle"] as? String)
    }

    func showBoard() { showMain() }

    func boardSnapshot() async -> [String: Any]? {
        guard await waitForBoardVoice() else { return nil }
        return await callPage("return window.__pbVoice.snapshot ? await window.__pbVoice.snapshot() : null;", [:]) as? [String: Any]
    }

    func boardJump(_ ref: [String: Any]) async -> Bool {
        guard await waitForBoardVoice() else { return false }
        let value = await callPage("return window.__pbVoice.jump ? await window.__pbVoice.jump(ref) : { ok: false };", ["ref": ref])
        return Self.ok(value)
    }

    /// Never loads the board: dictation only applies to a board that's open, in front, with its web view focused.
    @MainActor
    func focusedField() async -> DictationField? {
        guard let window, let webView, NSApp.isActive, window.isKeyWindow, !webView.isHidden,
              (window.firstResponder as? NSView)?.isDescendant(of: webView) == true
        else { return nil }
        return DictationField(await callPage("return window.__pbVoice?.focusedField ? await window.__pbVoice.focusedField() : null;", [:]))
    }

    func insertText(_ text: String) async -> Bool {
        let value = await callPage("return window.__pbVoice?.insertText ? await window.__pbVoice.insertText(text) : { ok: false };", ["text": text])
        return Self.ok(value)
    }

    private static func ok(_ value: Any?) -> Bool {
        let d = value as? [String: Any]
        return (d?["ok"] as? Bool) == true || (d?["ok"] as? NSNumber)?.boolValue == true
    }

    func boardVoiceReady() async -> Bool { await waitForBoardVoice() }

    /// True once the page exposes `window.__pbVoice` (within 10 s of asking).
    private func waitForBoardVoice() async -> Bool {
        await MainActor.run { requestBoard() }
        for _ in 0..<50 {
            if await callPage("return typeof window.__pbVoice === 'object' && window.__pbVoice !== null;", [:]) as? Bool == true { return true }
            try? await Task.sleep(nanoseconds: 200_000_000)
        }
        return false
    }

    @MainActor
    private func callPage(_ body: String, _ args: [String: Any]) async -> Any? {
        guard let webView, let url = webView.url, inScope(url) else { return nil }
        return await withCheckedContinuation { cont in
            webView.callAsyncJavaScript(body, arguments: args, in: nil, in: .page) { result in
                switch result {
                case .success(let value): cont.resume(returning: value)
                case .failure: cont.resume(returning: nil)
                }
            }
        }
    }

    /// Messages from the board: its header mic button and Settings → Voice. Only the board's own page counts.
    func voiceMessage(_ message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url ?? webView.url, inScope(url),
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        log("pbVoice: \(type)")
        switch type {
        case "open": voice.startFromButton()
        case "settings": voice.openSettings()
        case "download-model": voice.downloadModel()
        case "add-speechify-key": voice.openSettings()
        case "prefs": if let prefs = body["prefs"] as? [String: Any] { voice.applyBoardPrefs(prefs) }
        default: break
        }
    }

    func load(_ url: URL, cache: URLRequest.CachePolicy = .useProtocolCachePolicy) {
        if url.isFileURL {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            webView.load(URLRequest(url: url, cachePolicy: cache))
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { showMain() }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    /// The board saves on `visibilitychange` and `pagehide` (a browser tab gets those when it closes); quitting a window
    /// gives neither, so hide the window and send `pagehide` first, then give the save a moment to land.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if quitting || webView == nil || !boardRequested { return .terminateNow }
        quitting = true
        window.orderOut(nil)
        var done = false
        let finish = {
            if done { return }
            done = true
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        webView.callAsyncJavaScript(
            "dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })); await new Promise((r) => setTimeout(r, 300));",
            arguments: [:], in: nil, in: .page) { _ in finish() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { finish() }
        return .terminateLater
    }

    // MARK: Menus

    func buildMenu() -> NSMenu {
        let main = NSMenu()
        func submenu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            holder.submenu = menu
            main.addItem(holder)
            return menu
        }
        func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            return i
        }

        let services = NSMenu()
        let servicesItem = item("Services", nil)
        servicesItem.submenu = services
        NSApp.servicesMenu = services
        _ = submenu("Project Board", [
            item("About Project Board", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("Settings…", #selector(openSettings), ","),
            .separator(),
            servicesItem,
            .separator(),
            item("Hide Project Board", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quit Project Board", #selector(NSApplication.terminate(_:)), "q"),
        ])
        _ = submenu("File", [
            item("Open in Browser", #selector(openInBrowser), "o", [.command, .shift]),
            .separator(),
            item("Close Window", #selector(NSWindow.performClose(_:)), "w"),
        ])
        // Undo and Redo go to the page first: the board's own ⌘Z handles board undo, and text fields keep native undo.
        _ = submenu("Edit", [
            item("Undo", Selector(("undo:")), "z"),
            item("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Paste and Match Style", #selector(NSTextView.pasteAsPlainText(_:)), "v", [.command, .option, .shift]),
            item("Delete", #selector(NSText.delete(_:))),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        _ = submenu("View", [
            item("Reload Page", #selector(reloadPage), "r"),
            .separator(),
            item("Actual Size", #selector(zoomReset), "0"),
            item("Zoom In", #selector(zoomIn), "+"),
            item("Zoom In", #selector(zoomIn), "="),
            item("Zoom Out", #selector(zoomOut), "-"),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ]).items[4].isHidden = true  // the second Zoom In only adds ⌘= (no Shift needed)
        let windowMenu = submenu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            .separator(),
            item("Project Board", #selector(showMain), "1"),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp.windowsMenu = windowMenu
        let help = submenu("Help", [item("Project Board Help", #selector(openHelp), "?")])
        NSApp.helpMenu = help
        return main
    }

    @objc func openSettings() {
        showMain()
        webView.evaluateJavaScript("document.querySelector('[data-settings-trigger]')?.click()")
    }

    /// Brings the board back, from the menu bar too: a Dock icon and menus again while the window is open.
    @objc func showMain() {
        guard window != nil else { return }
        requestBoard()
        if NSApp.activationPolicy() != .regular { NSApp.setActivationPolicy(.regular) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc func openInBrowser() {
        let url = webView.url.flatMap { inScope($0) ? $0 : nil } ?? Config.startURL
        openExternal(url)
    }

    @objc func openHelp() { openExternal(Config.helpURL) }

    @objc func reloadPage() {
        if let url = webView.url, inScope(url) { webView.reload() } else { load(Config.startURL) }
    }

    func setZoom(_ z: CGFloat) {
        webView.pageZoom = min(3, max(0.5, (z * 10).rounded() / 10))
        UserDefaults.standard.set(Double(webView.pageZoom), forKey: "PageZoom")
    }

    @objc func zoomIn() { setZoom(webView.pageZoom + 0.1) }
    @objc func zoomOut() { setZoom(webView.pageZoom - 0.1) }
    @objc func zoomReset() { setZoom(1) }

    func openExternal(_ url: URL) {
        log("external: \(url.absoluteString)")
        if Config.testNoExternal { return }
        NSWorkspace.shared.open(url)
    }

    // MARK: Navigation

    func webView(_ wv: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if let frame = action.targetFrame, !frame.isMainFrame { return decisionHandler(.allow) }
        if isBlankOrLocal(url) { return decisionHandler(.allow) }
        let isPopup = wv !== webView
        if action.targetFrame == nil {
            // A link with target=_blank: the bridge's pages get an in-app window (createWebViewWith), the rest the browser.
            if isLoopback(url) && !inScope(url) { return decisionHandler(.allow) }
            openExternal(url)
            return decisionHandler(.cancel)
        }
        if !isPopup {
            if inScope(url) { return decisionHandler(.allow) }
            openExternal(url)
            return decisionHandler(.cancel)
        }
        // The Allow window: the bridge's pages stay in it; its "Return to Project Board" brings the main window forward.
        if isLoopback(url) && !inScope(url) { return decisionHandler(.allow) }
        if inScope(url) {
            closePopup(wv)
            showMain()
        } else {
            openExternal(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ wv: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ wv: WKWebView, didFinish navigation: WKNavigation!) {
        guard wv === webView else { return }
        triedCache = false
        if webView.isHidden {
            webView.isHidden = false
            window.backgroundColor = webView.underPageBackgroundColor
            log(String(format: "loaded: %.0f ms after launch", Date().timeIntervalSince(launchedAt) * 1000))
        }
        if Config.smoke { pollSmoke(tries: 0) }
    }

    func webView(_ wv: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard wv === webView else { return }
        let e = error as NSError
        guard e.domain == NSURLErrorDomain, e.code != NSURLErrorCancelled else { return }
        log("load failed: \(e.code)")
        if Config.smoke { return finishSmoke(error: "load failed \(e.code)") }
        // Offline at launch: what this Mac's web cache still has may be enough, since the board itself lives in storage.
        if !triedCache && !Config.startURL.isFileURL {
            triedCache = true
            return load(Config.startURL, cache: .returnCacheDataDontLoad)
        }
        showOffline()
    }

    func webViewWebContentProcessDidTerminate(_ wv: WKWebView) {
        if wv === webView { reloadPage() } else { closePopup(wv) }
    }

    func showOffline() {
        let page = """
        <!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark">
        <style>
        body{margin:0;height:100vh;display:grid;place-items:center;font:15px/1.5 -apple-system,system-ui,sans-serif;
        background:#faf9f5;color:#5e5d59;text-align:center}
        h1{font-size:17px;font-weight:600;color:#1f1e1d;margin:0 0 6px}
        a{color:inherit;font-weight:600}
        @media (prefers-color-scheme: dark){body{background:#1c1b19;color:#b8b6ae}h1{color:#f2f0ea}}
        </style>
        <main><h1>Can’t reach Project Board</h1><p>Check your internet connection, then <a href="\(Config.startURL.absoluteString)">try again</a>.</p></main>
        """
        webView.loadHTMLString(page, baseURL: nil)
        webView.isHidden = false
    }

    // MARK: Windows the page opens

    /// The bridge's Allow window (a blank one Connect points later, or the page itself) opens as a small window of this
    /// app, sharing the page's process and storage, as a browser popup would. Every other site goes to the default browser.
    func webView(_ wv: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView?
    {
        let url = action.request.url
        if let url, !isBlankOrLocal(url), !isLoopback(url) || inScope(url) {
            if inScope(url) { load(url) } else { openExternal(url) }
            return nil
        }
        let width = windowFeatures.width?.doubleValue ?? 460
        let height = windowFeatures.height?.doubleValue ?? 600
        let popup = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: configuration)
        popup.navigationDelegate = self
        popup.uiDelegate = self
        let win = NSWindow(contentRect: popup.frame, styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        win.title = "Connect"
        win.isReleasedWhenClosed = false
        win.tabbingMode = .disallowed
        win.contentView = popup
        win.delegate = self
        let main = window.frame
        win.setFrameOrigin(NSPoint(x: main.midX - width / 2, y: main.midY - height / 2))
        popups[win] = popup
        win.makeKeyAndOrderFront(nil)
        log("popup: \(url?.absoluteString ?? "")")
        return popup
    }

    func webViewDidClose(_ wv: WKWebView) { closePopup(wv) }

    func closePopup(_ wv: WKWebView) {
        guard let win = popups.first(where: { $0.value === wv })?.key else { return }
        popups[win] = nil
        win.close()
        log("popup closed")
    }

    func windowWillClose(_ note: Notification) {
        guard let win = note.object as? NSWindow else { return }
        guard win !== window else {
            // Closing the board keeps voice running from the menu bar; Quit (⌘Q or the menu bar menu) quits.
            DispatchQueue.main.async {
                if !self.quitting && !self.window.isVisible { NSApp.setActivationPolicy(.accessory) }
            }
            return
        }
        popups[win] = nil
    }

    func webView(_ wv: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void)
    {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.beginSheetModal(for: wv.window ?? window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }

    func webView(_ wv: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void)
    {
        let alert = NSAlert()
        alert.messageText = message
        alert.beginSheetModal(for: wv.window ?? window) { _ in completionHandler() }
    }

    func webView(_ wv: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void)
    {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: wv.window ?? window) { completionHandler($0 == .alertFirstButtonReturn) }
    }

    // MARK: Downloads (Download a backup)

    func webView(_ wv: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ wv: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void)
    {
        if let dir = Config.testDownloads {
            let url = URL(fileURLWithPath: dir).appendingPathComponent(suggestedFilename)
            try? FileManager.default.removeItem(at: url)
            return completionHandler(url)
        }
        // A save panel, like Safari's "Ask where to save": the person picks the place, so macOS asks no folder permission.
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { return completionHandler(nil) }
            try? FileManager.default.removeItem(at: url)  // the panel already asked about replacing it
            completionHandler(url)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        log("download finished")
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        log("download failed: \((error as NSError).code)")
        if (error as NSError).code == NSUserCancelledError || Config.testing { return }
        let alert = NSAlert()
        alert.messageText = "The download didn’t finish."
        alert.informativeText = error.localizedDescription
        alert.beginSheetModal(for: window)
    }

    // MARK: Test hooks

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "pbVoice" { return voiceMessage(message) }
        guard let text = message.body as? String else { return }
        if text.hasPrefix("snap:"), let dir = Config.testOut {
            let name = String(text.dropFirst(5))
            webView.takeSnapshot(with: nil) { image, _ in
                guard let tiff = image?.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                      let png = rep.representation(using: .png, properties: [:]) else { return }
                try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
                log("snap: \(name)")
            }
        } else if text == "quit" {
            NSApp.terminate(nil)
        } else if text.hasPrefix("menu:") {
            // Runs a menu command the way choosing it does (key equivalents are AppKit's own).
            let title = String(text.dropFirst(5))
            func find(_ menu: NSMenu) -> (NSMenu, Int)? {
                for (i, item) in menu.items.enumerated() {
                    if item.title == title && !item.isHidden { return (menu, i) }
                    if let sub = item.submenu, let hit = find(sub) { return hit }
                }
                return nil
            }
            if let (menu, index) = find(NSApp.mainMenu!) { menu.performActionForItem(at: index) } else { log("no menu item: \(title)") }
        } else if text == "frame" {
            let bg = window.backgroundColor.usingColorSpace(.sRGB).map { String(format: "#%02x%02x%02x", Int($0.redComponent * 255), Int($0.greenComponent * 255), Int($0.blueComponent * 255)) } ?? "?"
            log("frame: \(NSStringFromRect(window.frame)) zoom: \(webView.pageZoom) background: \(bg)")
        } else if text.hasPrefix("setframe:") {
            window.setFrame(NSRectFromString(String(text.dropFirst(9))), display: true)
        } else {
            log("page: \(text)")
        }
    }

    func pollSmoke(tries: Int) {
        let check = "JSON.stringify({ title: document.title, ua: navigator.userAgent, ready: !!document.querySelector('[data-settings-trigger]'), mac: window.projectBoardMac || null })"
        webView.evaluateJavaScript(check) { result, _ in
            let json = result as? String ?? "{}"
            if json.contains("\"ready\":true") {
                let menus = NSApp.mainMenu?.items.map(\.title).joined(separator: ",") ?? ""
                log("smoke: \(json)")
                log("menus: \(menus)")
                log("frameAutosave: \(self.window.frameAutosaveName)")
                Task {
                    let cards = await self.boardVoiceReady() ? await self.boardCards() : nil
                    log("smoke voice: \(cards.map { "__pbVoice cards \($0.count)" } ?? "no __pbVoice")")
                    let snapshot = await self.boardSnapshot()
                    let field = await self.callPage("return typeof window.__pbVoice?.focusedField === 'function' && typeof window.__pbVoice?.insertText === 'function';", [:]) as? Bool
                    log("smoke voice: snapshot \(snapshot?["cards"] is [Any] ? "cards" : "none") field \(field == true ? "yes" : "no")")
                    exit(0)
                }
            }
            if tries >= 60 { return self.finishSmoke(error: "board never rendered: \(json)") }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.pollSmoke(tries: tries + 1) }
        }
    }

    func finishSmoke(error: String) {
        FileHandle.standardError.write("smoke failed: \(error)\n".data(using: .utf8)!)
        exit(1)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
