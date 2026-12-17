// The Mac app's own connection to the bridge (D-187), for voice. It pairs the way the board does (D-135): the bridge's
// Allow page with a one-time challenge (`/pair?client=mac&challenge=…`, which the bridge shows as "Project Board for
// Mac"), then `POST /pair/claim` with the verifier. Its requests carry no Origin header: that's how the bridge tells
// the Mac app from a browser, and it binds the token to the app alone. The token lives in this Mac's keychain, goes
// only in the Authorization header (or the WebSocket's subprotocol), and is never logged or shown. The cloud key is
// passed straight through to the bridge and never kept here.
import AppKit
import CryptoKit
import Foundation
import Security
import WebKit

enum BridgeError: Error, Equatable {
    case unpaired
    case notReady
    case unreachable
    /// The status and the bridge's `error` code (or `reason`).
    case http(Int, String?)
    /// The cloud key was refused, with the bridge's reason.
    case key(String?)
    /// Undo came too late, or for a message the bridge didn't send.
    case notUndone

    var words: String {
        switch self {
        case .unpaired: return "Connect Project Board to the bridge first."
        case .notReady: return VoiceWords.bridgeError("not_ready", status: 409)
        case .unreachable: return "Can’t reach the bridge on this Mac."
        case .http(let status, let code): return VoiceWords.bridgeError(code, status: status)
        case .key(let reason): return VoiceWords.cloudKey(reason)
        case .notUndone: return "Couldn’t undo. It may already be too late."
        }
    }
}

enum ModelOp { case download, pause, remove }

protocol VoiceBridge: AnyObject {
    var isPaired: Bool { get }
    func health() async throws -> BridgeHealth
    func update() async throws
    func status() async throws -> VoiceStatus
    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String
    /// The request for `WS /voice/live`, or nil when unpaired.
    func liveRequest() -> URLRequest?
    func intent(transcript: String, cards: [BoardCard]) async throws -> IntentAnswer
    /// A spoken question with the board's snapshot (`POST /voice/ask`, contract 4). An older bridge answers 404.
    func ask(question: String, board: [String: Any]) async throws -> AskAnswer
    func people(_ query: String) async throws -> [Person]
    /// `threadTs`: a reply in that thread of the conversation in `to`.
    func send(to: Recipient, text: String, clientId: String, threadTs: String?) async throws -> SlackSendResult
    func unsend(channel: String, ts: String) async throws
    func model(_ op: ModelOp) async throws
    func setCloudKey(_ key: String) async throws
    func removeCloudKey() async throws
    func setCloudLimit(words: Int) async throws
}

enum Keychain {
    private static var service: String { (Bundle.main.bundleIdentifier ?? "project-board") + ".bridge" }

    static func read(_ account: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                    kSecAttrAccount as String: account, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ account: String, _ value: String?) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                   kSecAttrAccount as String: account]
        SecItemDelete(base as CFDictionary)
        guard let value else { return }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        add[kSecAttrLabel as String] = "Project Board bridge connection"
        SecItemAdd(add as CFDictionary, nil)
    }
}

final class BridgeClient: VoiceBridge {
    static let clientName = "Project Board for Mac"
    let base: URL
    private let session: URLSession
    private var cachedToken: String?
    private var loaded = false
    private let tokenLock = NSRecursiveLock()
    /// False for a scripted test run: the token stays in memory and never touches this Mac's keychain.
    private let keepsToken: Bool

    init(base: URL, keepsToken: Bool = true) {
        self.base = base
        self.keepsToken = keepsToken
        if !keepsToken { loaded = true }
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 20
        config.httpCookieAcceptPolicy = .never
        config.urlCache = nil
        session = URLSession(configuration: config)
    }

    private var token: String? {
        get {
            tokenLock.lock()
            defer { tokenLock.unlock() }
            if !loaded {
                cachedToken = Keychain.read("token")
                loaded = true
            }
            return cachedToken
        }
        set {
            tokenLock.lock()
            defer { tokenLock.unlock() }
            cachedToken = newValue
            loaded = true
            if keepsToken { Keychain.write("token", newValue) }
        }
    }

    var isPaired: Bool { token != nil }

    private func forgetRejectedToken(_ request: URLRequest) {
        tokenLock.lock()
        defer { tokenLock.unlock() }
        if let current = token, request.value(forHTTPHeaderField: "Authorization") == "Bearer \(current)" {
            token = nil
        }
    }

    private func request(_ method: String, _ path: String, query: [URLQueryItem] = [], auth: Bool = true) -> URLRequest? {
        var comps = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { comps.queryItems = query }
        var req = URLRequest(url: comps.url!)
        req.httpMethod = method
        req.setValue(Self.clientName, forHTTPHeaderField: "X-PB-Client")
        req.setValue("ProjectBoardMac/\(Config.version) (Macintosh; Mac OS X)", forHTTPHeaderField: "User-Agent")
        if auth {
            guard let token else { return nil }
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return req
    }

    private func call(_ method: String, _ path: String, query: [URLQueryItem] = [], json: Any? = nil, body: Data? = nil,
                      headers: [String: String] = [:], auth: Bool = true, timeout: TimeInterval = 20) async throws -> Data
    {
        guard var req = request(method, path, query: query, auth: auth) else { throw BridgeError.unpaired }
        req.timeoutInterval = timeout
        if let json {
            req.httpBody = try JSONSerialization.data(withJSONObject: json)
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        } else if let body {
            req.httpBody = body
        }
        headers.forEach { req.setValue($1, forHTTPHeaderField: $0) }
        let data: Data
        let response: URLResponse
        do { (data, response) = try await session.data(for: req) } catch { throw BridgeError.unreachable }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        switch code {
        case 200..<300: return data
        case 401:
            if auth { forgetRejectedToken(req) }
            throw BridgeError.unpaired
        default:
            // 409 is also `busy`, `needs_connect`, `paused`…: only `not_ready` means the accurate model isn't there.
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let error = json?["error"] as? String
            if code == 409 && error == "not_ready" { throw BridgeError.notReady }
            throw BridgeError.http(code, error ?? json?["reason"] as? String)
        }
    }

    func health() async throws -> BridgeHealth {
        try JSONDecoder().decode(BridgeHealth.self, from: try await call("GET", "/health", auth: false, timeout: 4))
    }

    func update() async throws {
        _ = try await call("POST", "/update", json: [String: Any](), timeout: 10)
    }

    func status() async throws -> VoiceStatus {
        try JSONDecoder().decode(VoiceStatus.self, from: try await call("GET", "/voice/status", timeout: 5))
    }

    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String {
        let pcm = samples.withUnsafeBufferPointer { Data(buffer: $0) }
        let context = String(data: try JSONSerialization.data(withJSONObject: ["terms": Array(terms.prefix(200))]), encoding: .utf8) ?? "{}"
        let data = try await call("POST", "/voice/transcribe", body: pcm,
                                  headers: ["Content-Type": "audio/L16; rate=16000", "X-Voice-Context": context], timeout: 60)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return json?["text"] as? String ?? ""
    }

    func liveRequest() -> URLRequest? {
        guard let token, var req = request("GET", "/voice/live", auth: false) else { return nil }
        var comps = URLComponents(url: req.url!, resolvingAgainstBaseURL: false)!
        comps.scheme = base.scheme == "https" ? "wss" : "ws"
        req.url = comps.url
        req.setValue("pb-voice, \(token)", forHTTPHeaderField: "Sec-WebSocket-Protocol")
        return req
    }

    /// `supports: ["thread"]` tells the bridge this app shows a thread reply's original and sends it in the thread.
    func intent(transcript: String, cards: [BoardCard]) async throws -> IntentAnswer {
        let data = try await call("POST", "/voice/intent", json: ["transcript": transcript, "cards": cards.map { ["id": $0.id, "title": $0.title] },
                                                               "supports": ["thread"]],
                                  timeout: 30)
        return try JSONDecoder().decode(IntentAnswer.self, from: data)
    }

    func ask(question: String, board: [String: Any]) async throws -> AskAnswer {
        let data = try await call("POST", "/voice/ask", json: ["question": question, "board": board], timeout: 30)
        return try JSONDecoder().decode(AskAnswer.self, from: data)
    }

    func people(_ query: String) async throws -> [Person] {
        Person.decodeList(try await call("GET", "/slack/people", query: [URLQueryItem(name: "q", value: query)], timeout: 8))
    }

    func send(to: Recipient, text: String, clientId: String, threadTs: String?) async throws -> SlackSendResult {
        var body: [String: Any] = ["to": ["kind": to.kind, "ids": to.ids, "labels": to.labels], "text": text, "clientId": clientId]
        if let threadTs { body["thread_ts"] = threadTs }
        let data = try await call("POST", "/slack/send", json: body)
        return try JSONDecoder().decode(SlackSendResult.self, from: data)
    }

    /// The bridge answers 200 `{ ok: false, reason: "expired" | "unknown" | "upstream" }` when it couldn't delete it.
    func unsend(channel: String, ts: String) async throws {
        let data = try await call("POST", "/slack/unsend", json: ["channel": channel, "ts": ts])
        let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard json?["ok"] as? Bool == true else { throw BridgeError.notUndone }
    }

    func model(_ op: ModelOp) async throws {
        switch op {
        case .download: _ = try await call("POST", "/voice/model/download", json: [String: Any]())
        case .pause: _ = try await call("POST", "/voice/model/pause", json: [String: Any]())
        case .remove: _ = try await call("DELETE", "/voice/model")
        }
    }

    func setCloudKey(_ key: String) async throws {
        let data = try await call("POST", "/voice/speechify/key", json: ["key": key])
        let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        if json?["ok"] as? Bool == false { throw BridgeError.key(json?["reason"] as? String) }
    }

    func removeCloudKey() async throws {
        _ = try await call("DELETE", "/voice/speechify/key")
    }

    func setCloudLimit(words: Int) async throws {
        _ = try await call("PUT", "/voice/speechify/limit", json: ["words": words])
    }

    // MARK: Pairing

    /// The Allow page for a fresh challenge, and the claim loop: every 1.5 s for up to 5 minutes, counting `expired`
    /// only once a claim has answered `waiting` (the bridge learns the challenge when its page loads).
    func pair(open: (URL) -> Void) async throws {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { throw BridgeError.unreachable }
        let verifier = Data(bytes).base64URL
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
        var comps = URLComponents(url: base.appendingPathComponent("/pair"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "client", value: "mac"), URLQueryItem(name: "challenge", value: challenge)]
        open(comps.url!)
        let deadline = Date().addingTimeInterval(300)
        var seenWaiting = false
        while Date() < deadline {
            try await Task.sleep(nanoseconds: 1_500_000_000)
            guard let data = try? await call("POST", "/pair/claim", json: ["verifier": verifier], auth: false, timeout: 4),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            else { continue }
            switch json["status"] as? String {
            case "paired":
                guard let token = json["token"] as? String else { throw BridgeError.http(502, nil) }
                self.token = token
                return
            case "cancelled": throw CancellationError()
            case "expired": if seenWaiting { throw BridgeError.http(410, "expired") }
            default: seenWaiting = true
            }
        }
        throw BridgeError.http(410, "expired")
    }

    func disconnect() async {
        _ = try? await call("DELETE", "/pair", timeout: 4)
        token = nil
    }
}

extension Data {
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

/// The bridge's Allow page in a small window of this app. Its pages are same-origin to the bridge, so a throwaway
/// website data store is enough; `window.close()` after Allow closes it.
final class AllowWindow: NSObject, WKUIDelegate, WKNavigationDelegate, NSWindowDelegate {
    private var window: NSWindow?
    private var onClose: (() -> Void)?

    func show(_ url: URL, onClose: @escaping () -> Void) {
        self.onClose = onClose
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 460, height: 600), configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        let win = NSWindow(contentRect: web.frame, styleMask: [.titled, .closable], backing: .buffered, defer: false)
        win.title = "Connect \(BridgeClient.clientName)"
        win.isReleasedWhenClosed = false
        win.contentView = web
        win.delegate = self
        win.center()
        window = win
        web.load(URLRequest(url: url))
        NSApp.activate(ignoringOtherApps: true)
        win.makeKeyAndOrderFront(nil)
    }

    func close() { window?.close() }

    func webViewDidClose(_ webView: WKWebView) { close() }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // "Return to Project Board" leaves the bridge: just close this window.
        if let url = action.request.url, !isLoopback(url), !isBlankOrLocal(url) {
            close()
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func windowWillClose(_ note: Notification) {
        window = nil
        onClose?()
        onClose = nil
    }
}
