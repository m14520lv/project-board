// Scripted voice for tests and screenshot passes (D-187): `PB_VOICE_SCRIPT=<file.json>` plays a list of steps into
// the real panel (live hypotheses, the level, the final text, actions, Send) against FakeBridge, with no microphone,
// network, or board. `snap` steps capture the panel with screencapture. Read only from the environment of a Terminal
// launch, like the other test hooks.
//
// { "appearance": "dark", "out": "/tmp/shots", "prefix": "dark", "interval": 0.25,
//   "status": { …GET /voice/status… }, "cards": [{ "id": "c1", "title": "Launch" }], "final": "…", "actions": [ … ],
//   "steps": [ { "do": "listen" }, { "live": "Tell" }, { "level": 0.6 }, { "snap": "listening" }, { "do": "stop" },
//              { "wait": 0.8 }, { "send": 0 }, { "say": "send it" }, { "do": "onboarding" }, { "do": "close" }, { "do": "quit" } ] }
//
// For §20.6–§20.9: `{ "field": { "kind": "item", "label": "Item on Launch" } }` focuses a fake board field (null
// unfocuses it); `{ "final": "…", "actions": [ … ], "answer": { … } }` set what the next stop hears and what the bridge
// answers; `{ "jump": 0 }` clicks an answer's ref; `{ "do": "history" }`, `{ "reuse": 0 }`, `{ "delete": 0 }`,
// `{ "do": "clear-history" }`, `{ "do": "history-off" }`, and `{ "do": "history-file" }` (its mode, never its text).
//
// With PB_VOICE_BRIDGE=live (a local test bridge at PB_BRIDGE_URL), `{ "do": "pair" }` runs the real pairing (the Allow
// page's URL is logged for the harness to approve), `{ "do": "status" }` reads /voice/status, `{ "clip": "a.wav" }`
// (16 kHz mono 16-bit) is what `stop` sends to the accurate pass, and the final text goes to the real /voice/intent.
// `send` steps are skipped there: a scripted run never posts to Slack.
import AppKit
import SwiftUI

final class FakeBridge: VoiceBridge {
    var statusValue: VoiceStatus?
    var final = ""
    var actions: [VoiceAction] = []
    var sendOK = true
    var sent: [(Recipient, String, String?)] = []
    var answer: AskAnswer?
    var asked: [(String, [String: Any])] = []
    var isPaired = true
    var contract = 4
    var offline = false
    var reply: String?
    var feature: String?
    var intents = 0
    var lookups = 0
    var unauthorized = false
    var downloads = 0

    func health() async throws -> BridgeHealth {
        if offline { throw BridgeError.unreachable }
        return BridgeHealth(contract: contract, updater: true)
    }
    func update() async throws { contract = 4 }

    func status() async throws -> VoiceStatus {
        if unauthorized { isPaired = false; throw BridgeError.unpaired }
        guard let statusValue else { throw BridgeError.unreachable }
        return statusValue
    }
    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String { final }
    func liveRequest() -> URLRequest? { nil }
    func intent(transcript: String, cards: [BoardCard]) async throws -> IntentAnswer {
        intents += 1
        try await Task.sleep(nanoseconds: 300_000_000)
        return IntentAnswer(actions: actions, reply: reply, feature: feature)
    }
    /// No `answer` in the script: answers as an older bridge would, 404.
    func ask(question: String, board: [String: Any]) async throws -> AskAnswer {
        try await Task.sleep(nanoseconds: 500_000_000)
        asked.append((question, board))
        guard let answer else { throw BridgeError.http(404, "not_found") }
        return answer
    }
    func people(_ query: String) async throws -> [Person] {
        lookups += 1
        return [Person(id: "U100", label: "Sam Lee"), Person(id: "U101", label: "Samira Diaz"),
                Person(id: "U102", label: "Demo Tran")].filter { $0.label.lowercased().contains(query.lowercased()) }
    }
    func send(to: Recipient, text: String, clientId: String, threadTs: String?) async throws -> SlackSendResult {
        try await Task.sleep(nanoseconds: 400_000_000)
        sent.append((to, text, threadTs))
        return sendOK ? SlackSendResult(ok: true, channel: "D0FAKE", ts: "1700000000.000100", undoUntil: Date().addingTimeInterval(8))
            : SlackSendResult(ok: false, reason: "not_allowed", fallback: .init(deepLink: "slack://open"))
    }
    func unsend(channel: String, ts: String) async throws {}
    func model(_ op: ModelOp) async throws {
        downloads += 1
        statusValue?.accurate = .init(state: "downloading", progress: .init(bytes: 1.2e9, total: 3e9))
    }
    func setCloudKey(_ key: String) async throws {}
    func removeCloudKey() async throws {}
    func setCloudLimit(words: Int) async throws {}
}

/// The fake board for scripted runs: cards from the script; apply always lands. A `field` step focuses a fake text
/// field, which takes dictated text until the next listen.
final class FakeBoard: BoardAccess {
    var cards: [BoardCard] = []
    var field: DictationField?
    var typed: [String] = []
    var jumps: [String] = []
    func boardCards() async -> [BoardCard] { cards }
    func boardApply(_ action: [String: Any]) async -> (ok: Bool, cardTitle: String?) {
        let id = action["cardId"] as? String
        return (true, cards.first { $0.id == id }?.title)
    }
    func showBoard() {}
    func boardSnapshot() async -> [String: Any]? {
        ["today": "2026-12-17", "cards": cards.map { ["id": $0.id, "title": $0.title, "items": [Any]()] }, "chat": [Any]()]
    }
    func boardJump(_ ref: [String: Any]) async -> Bool {
        guard let id = ref["cardId"] as? String, cards.contains(where: { $0.id == id }) else { return false }
        jumps.append(id)
        return true
    }
    func focusedField() async -> DictationField? { field }
    func insertText(_ text: String) async -> Bool {
        guard field != nil else { return false }
        typed.append(text)
        return true
    }
}

@MainActor
final class VoiceScript {
    let controller: VoiceController
    let bridge: VoiceBridge
    let board = FakeBoard()
    private var steps: [[String: Any]] = []
    private var interval: TimeInterval = 0.25
    private var out: String?
    private var prefix = ""
    private var clip: [Int16] = []
    /// `"capture": "views"`: draw the panel's own views on a plain backdrop, never what's on screen behind it.
    private var viewsOnly = false

    init(path: String, controller: VoiceController, bridge: VoiceBridge) {
        self.controller = controller
        self.bridge = bridge
        controller.board = board
        guard let data = FileManager.default.contents(atPath: path),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            log("voice script: unreadable \(path)")
            return
        }
        if let c = json["cards"], let d = try? JSONSerialization.data(withJSONObject: c) {
            board.cards = (try? JSONDecoder().decode([BoardCard].self, from: d)) ?? []
        }
        if let fake = bridge as? FakeBridge {
            if let s = json["status"], let d = try? JSONSerialization.data(withJSONObject: s) {
                fake.statusValue = try? JSONDecoder().decode(VoiceStatus.self, from: d)
            }
            if let a = json["actions"], let d = try? JSONSerialization.data(withJSONObject: ["actions": a]) {
                fake.actions = (try? JSONDecoder().decode(IntentAnswer.self, from: d))?.actions ?? []
            }
            fake.final = json["final"] as? String ?? ""
            fake.sendOK = json["sendOK"] as? Bool ?? true
            setAnswer(json["answer"], on: fake)
        }
        interval = json["interval"] as? Double ?? 0.25
        let env = ProcessInfo.processInfo.environment
        out = env["PB_VOICE_SHOTS"] ?? json["out"] as? String
        prefix = env["PB_VOICE_THEME"] ?? json["prefix"] as? String ?? ""
        viewsOnly = json["capture"] as? String == "views"
        steps = json["steps"] as? [[String: Any]] ?? []
        PanelSurface.forceSolid = json["surface"] as? String == "solid"
        switch env["PB_VOICE_THEME"] ?? json["appearance"] as? String {
        case "dark": NSApp.appearance = NSAppearance(named: .darkAqua)
        case "light": NSApp.appearance = NSAppearance(named: .aqua)
        default: break
        }
    }

    func run() {
        Task {
            for step in steps {
                await perform(step)
            }
            log("voice script: done")
        }
    }

    private func setAnswer(_ raw: Any?, on fake: FakeBridge) {
        guard let raw else { return }
        if JSONSerialization.isValidJSONObject(raw), let d = try? JSONSerialization.data(withJSONObject: raw) {
            fake.answer = try? JSONDecoder().decode(AskAnswer.self, from: d)
        } else {
            fake.answer = nil
        }
    }

    private func perform(_ step: [String: Any]) async {
        if step.keys.contains("field") {
            board.field = DictationField(step["field"])
        }
        if let fake = bridge as? FakeBridge {
            if let final = step["final"] as? String { fake.final = final }
            if let paired = step["paired"] as? Bool { fake.isPaired = paired }
            if let unauthorized = step["unauthorized"] as? Bool { fake.unauthorized = unauthorized }
            if let offline = step["offline"] as? Bool { fake.offline = offline }
            if let contract = step["contract"] as? Int { fake.contract = contract }
            if let state = step["model"] as? String { fake.statusValue?.accurate = .init(state: state) }
            if step.keys.contains("reply") { fake.reply = step["reply"] as? String; fake.feature = step["feature"] as? String }
            if let expected = step["expect"] as? [String: Int] {
                let model = controller.model
                if expected["hidden"] == 1 {
                    // Under load the window server can coalesce background wakeups. Still require the
                    // real timer and exit transition to finish, never close the panel from this step.
                    for _ in 0..<40 where model.phase != .hidden { try? await Task.sleep(nanoseconds: 100_000_000) }
                }
                if let hidden = expected["hidden"], let deadline = model.countdown {
                    log("voice: expected hidden \(hidden), countdown \(deadline.timeIntervalSinceNow)")
                }
                let actual = ["sent": fake.sent.count, "asked": fake.asked.count, "intents": fake.intents,
                              "items": model.items.count, "requests": controller.requestCount,
                              "suggestions": fake.lookups, "downloads": fake.downloads,
                              "blocked": model.items.first.map { $0.to.canSend(text: $0.text) ? 0 : 1 } ?? 0,
                              "undo": model.sentToasts.count,
                              "timer": model.countdown == nil ? 0 : 1, "hidden": model.phase == .hidden ? 1 : 0,
                              "noted": model.notice?.text == Conversation.noted ? 1 : 0,
                              "local": model.notice?.text == Conversation.local(fake.final) && model.notice != nil ? 1 : 0,
                              model.connection.rawValue: 1, controller.status?.accurate?.state ?? "unknown": 1]
                for (key, count) in expected where actual[key] != count {
                    log("voice script: assertion failed \(key)")
                    exit(1)
                }
            }
            if let text = step["edit"] as? String { controller.model.items[0].text = text }
            if let name = step["choose"] as? String, let match = await controller.people(name).first {
                controller.model.items[0].to.add(id: match.id, label: match.label)
            }
            if let a = step["actions"], let d = try? JSONSerialization.data(withJSONObject: ["actions": a]) {
                fake.actions = (try? JSONDecoder().decode(IntentAnswer.self, from: d))?.actions ?? []
            }
            if step.keys.contains("answer") { setAnswer(step["answer"], on: fake) }
        }
        if let action = step["do"] as? String {
            switch action {
            case "listen": controller.scriptListen()
            case "retry": controller.retry()
            case "update" where bridge is FakeBridge: controller.updateBridge()
            case "download" where bridge is FakeBridge: controller.downloadModel()
            case "clear-requests": controller.clearRequests()
            case "activity": controller.activity()
            case "undo" where bridge is FakeBridge:
                if let toast = controller.model.sentToasts.first { controller.undo(toast.id) }
            case "settings" where bridge is FakeBridge: controller.openSettings()
            case "stop": controller.scriptStop(clip: clip)
            case "pair": await pair()
            case "status":
                await controller.refreshStatus()
                let s = controller.status
                log("voice: status accurate \(s?.accurate?.state ?? "none") slack \(s?.canSendSlack ?? false) cloud \(s?.cloudConnected ?? false)")
            case "onboarding": controller.showOnboarding()
            case "history": controller.showHistory()
            case "clear-history": controller.clearHistory()
            case "history-off": controller.settings.keepHistory = false
            case "history-file": historyFile()
            case "close": controller.close()
            case "quit":
                log("voice script: done")
                NSApp.terminate(nil)
            default: log("voice script: unknown \(action)")
            }
        }
        if let text = step["live"] as? String {
            controller.scriptHypothesis(text)
        }
        if let level = step["level"] as? Double {
            controller.model.level = level
        }
        if let path = step["clip"] as? String {
            clip = Self.wav(path)
            log("voice: clip \(clip.count) samples")
        }
        if let index = step["send"] as? Int, controller.model.items.indices.contains(index) {
            if bridge is FakeBridge { controller.send(controller.model.items[index].id) } else { log("voice script: send skipped (live bridge)") }
        }
        if let index = step["apply"] as? Int, controller.model.items.indices.contains(index) {
            controller.apply(controller.model.items[index].id)
        }
        if let index = step["jump"] as? Int, let refs = controller.model.answer?.refs, refs.indices.contains(index) {
            controller.jump(refs[index])
        }
        if let index = step["reuse"] as? Int, controller.model.history.indices.contains(index) {
            controller.reuse(controller.model.history[index].id)
        }
        if let index = step["delete"] as? Int, controller.model.history.indices.contains(index) {
            controller.deleteHistory(controller.model.history[index].id)
        }
        if let said = step["say"] as? String, let command = SpokenCommand.parse(said) {
            controller.apply(command)
        }
        if let note = step["note"] as? String {
            controller.model.engineNote = note
        }
        if let name = step["snap"] as? String {
            try? await Task.sleep(nanoseconds: 450_000_000)
            snap(name)
        }
        if let name = step["settingsSnap"] as? String, let out, bridge is FakeBridge,
           let view = controller.settingsContent,
           let png = Self.render(view, dark: view.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua) {
            try? png.write(to: URL(fileURLWithPath: "\(out)/\(prefix)-\(name).png"))
        }
        let wait = step["wait"] as? Double ?? (step["snap"] == nil ? interval : 0)
        if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1e9)) }
        log("voice: phase \(controller.model.phase) words \(controller.model.words.count) items \(controller.model.items.count)")
    }

    /// The history file's permissions and backup flag, and how many entries it holds. Never what they say.
    private func historyFile() {
        let file = controller.historyFile
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: file.path) else { return log("voice: history file none") }
        let mode = String((attrs[.posixPermissions] as? NSNumber)?.intValue ?? 0, radix: 8)
        let excluded = (try? file.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup) == true
        let count = TranscriptHistory.decode(FileManager.default.contents(atPath: file.path) ?? Data()).entries.count
        let typed = board.typed.count
        log("voice: history file \(mode)\(excluded ? " no-backup" : "") entries \(count) typed \(typed)")
    }

    private func pair() async {
        guard let client = bridge as? BridgeClient else { return log("voice: pair skipped (fake bridge)") }
        do {
            try await client.pair { url in log("voice script: allow \(url.absoluteString)") }
            log("voice: paired")
        } catch {
            log("voice: pair failed \(error)")
        }
    }

    /// The samples of a 16 kHz mono 16-bit WAV (the `data` chunk), or none.
    static func wav(_ path: String) -> [Int16] {
        guard let data = FileManager.default.contents(atPath: path), data.count > 12 else { return [] }
        var at = 12
        while at + 8 <= data.count {
            let id = String(decoding: data[at..<at + 4], as: UTF8.self)
            let size = Int(data[at + 4]) | Int(data[at + 5]) << 8 | Int(data[at + 6]) << 16 | Int(data[at + 7]) << 24
            let body = at + 8
            if id == "data" {
                let end = min(data.count, body + size)
                return stride(from: body, to: end - 1, by: 2).map { Int16(bitPattern: UInt16(data[$0]) | UInt16(data[$0 + 1]) << 8) }
            }
            at = body + size + (size & 1)
        }
        return []
    }

    /// The panel's glass, as it sits on screen: the region under its visible part, not a window-only capture, so the
    /// backdrop the glass samples is in the picture.
    private func snap(_ name: String) {
        guard let out, let panel = controller.panel.panel, panel.isVisible, let screen = panel.screen ?? NSScreen.main else { return }
        let inset = PanelMetrics.margin - 14
        let frame = panel.frame.insetBy(dx: inset, dy: inset)
        let top = NSScreen.screens[0].frame.maxY
        let rect = "\(Int(frame.minX)),\(Int(top - frame.maxY)),\(Int(frame.width)),\(Int(frame.height))"
        _ = screen
        let file = "\(out)/\(prefix.isEmpty ? "" : prefix + "-")\(name).png"
        if viewsOnly, let view = panel.contentView,
           let png = Self.render(view, dark: panel.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua),
           (try? png.write(to: URL(fileURLWithPath: file))) != nil
        {
            return log("snap: \(file) (views)")
        }
        if viewsOnly { return log("snap failed: \(file)") }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        p.arguments = ["-x", "-R", rect, file]
        if (try? p.run()) != nil {
            p.waitUntilExit()
            if p.terminationStatus == 0 { return log("snap: \(file)") }
        }
        // Where screencapture can't run (a sandboxed shell), ask the window server for the same region directly.
        if let image = Self.windowImage(frame, below: CGWindowID(panel.windowNumber)), Self.hasPixels(image) {
            let rep = NSBitmapImageRep(cgImage: image)
            if let png = rep.representation(using: .png, properties: [:]), (try? png.write(to: URL(fileURLWithPath: file))) != nil {
                return log("snap: \(file) (window server)")
            }
        }
        // Without Screen Recording permission the window server returns nothing: draw the panel's own views instead, on
        // a plain backdrop. Layout, type, and color are exact; the glass shows as its in-process fallback tint.
        if let view = panel.contentView, let png = Self.render(view, dark: panel.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua),
           (try? png.write(to: URL(fileURLWithPath: file))) != nil
        {
            return log("snap: \(file) (views)")
        }
        log("snap failed: \(file)")
    }

    static func hasPixels(_ image: CGImage) -> Bool {
        guard let data = image.dataProvider?.data, let bytes = CFDataGetBytePtr(data) else { return false }
        let length = CFDataGetLength(data)
        var i = 0
        while i < length {
            if bytes[i] != 0 { return true }
            i += 97
        }
        return false
    }

    static func render(_ view: NSView, dark: Bool) -> Data? {
        let bounds = view.bounds
        let scale = view.window?.backingScaleFactor ?? 2
        guard let layer = view.layer,
              let ctx = CGContext(data: nil, width: Int(bounds.width * scale), height: Int(bounds.height * scale), bitsPerComponent: 8,
                                  bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        let backdrop = dark ? NSColor(srgbRed: 0.16, green: 0.17, blue: 0.2, alpha: 1) : NSColor(srgbRed: 0.86, green: 0.88, blue: 0.91, alpha: 1)
        ctx.setFillColor(backdrop.cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: bounds.width * scale, height: bounds.height * scale))
        ctx.translateBy(x: 0, y: bounds.height * scale)
        ctx.scaleBy(x: scale, y: -scale)
        layer.render(in: ctx)
        guard let image = ctx.makeImage() else { return nil }
        return NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
    }

    /// CGWindowListCreateImage, looked up at run time: the SDK marks it unavailable in favor of ScreenCaptureKit, which
    /// needs a permission prompt even for the app's own window. Region in global coordinates, top-left origin.
    static func windowImage(_ frame: NSRect, below window: CGWindowID) -> CGImage? {
        typealias Create = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
        guard let handle = dlopen(nil, RTLD_NOW), let sym = dlsym(handle, "CGWindowListCreateImage") else { return nil }
        let create = unsafeBitCast(sym, to: Create.self)
        let top = NSScreen.screens[0].frame.maxY
        let rect = CGRect(x: frame.minX, y: top - frame.maxY, width: frame.width, height: frame.height)
        // The panel and everything under it (kCGWindowListOptionOnScreenBelowWindow | IncludingWindow), at full resolution.
        return create(rect, 4 | 8, window, 8)?.takeRetainedValue()
    }
}

extension VoiceController {
    func scriptListen() {
        model.reset()
        model.toast = nil
        model.phase = .listening
        watchForField()
        panel.show()
        Task { await refreshStatus() }
        log("voice: listening")
    }

    func scriptHypothesis(_ text: String) {
        withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) {
            model.transcript.update(text)
            model.words = model.transcript.words
        }
    }

    func scriptStop(clip: [Int16]) {
        model.level = 0
        model.phase = .refining
        log("voice: refining")
        Task {
            cards = await board?.boardCards() ?? []
            if model.dictation == nil, let field = await fieldTask?.value { model.dictation = field }
            var accurate: String?
            if let fake = bridge as? FakeBridge {
                try? await Task.sleep(nanoseconds: 1_100_000_000)
                accurate = fake.final
            } else {
                do {
                    accurate = try await bridge.transcribe(clip, terms: cards.map(\.title))
                    log("voice: accurate")
                } catch {
                    log("voice: accurate failed \(error)")
                }
            }
            settle(FinalTranscript.choose(accurate: accurate, live: model.transcript.text))
        }
    }
}
