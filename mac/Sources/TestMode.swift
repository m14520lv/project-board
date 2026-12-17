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
    var sent: [(Recipient, String)] = []
    var isPaired = true

    func status() async throws -> VoiceStatus {
        guard let statusValue else { throw BridgeError.unreachable }
        return statusValue
    }
    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String { final }
    func liveRequest() -> URLRequest? { nil }
    func intent(transcript: String, cards: [BoardCard]) async throws -> [VoiceAction] {
        try await Task.sleep(nanoseconds: 300_000_000)
        return actions
    }
    func people(_ query: String) async throws -> [Person] {
        [Person(id: "U100", label: "Sam Lee"), Person(id: "U101", label: "Samira Diaz")].filter { $0.label.lowercased().contains(query.lowercased()) }
    }
    func send(to: Recipient, text: String, clientId: String) async throws -> SlackSendResult {
        try await Task.sleep(nanoseconds: 400_000_000)
        sent.append((to, text))
        return sendOK ? SlackSendResult(ok: true, channel: "D0FAKE", ts: "1700000000.000100", undoUntil: Date().addingTimeInterval(8))
            : SlackSendResult(ok: false, reason: "not_allowed", fallback: .init(deepLink: "slack://open"))
    }
    func unsend(channel: String, ts: String) async throws {}
    func model(_ op: ModelOp) async throws {}
    func setCloudKey(_ key: String) async throws {}
    func removeCloudKey() async throws {}
    func setCloudLimit(words: Int) async throws {}
}

/// The fake board for scripted runs: cards from the script; apply always lands.
final class FakeBoard: BoardAccess {
    var cards: [BoardCard] = []
    func boardCards() async -> [BoardCard] { cards }
    func boardApply(_ action: [String: Any]) async -> (ok: Bool, cardTitle: String?) {
        let id = action["cardId"] as? String
        return (true, cards.first { $0.id == id }?.title)
    }
    func showBoard() {}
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
        }
        interval = json["interval"] as? Double ?? 0.25
        out = json["out"] as? String
        prefix = json["prefix"] as? String ?? ""
        steps = json["steps"] as? [[String: Any]] ?? []
        PanelSurface.forceSolid = json["surface"] as? String == "solid"
        switch json["appearance"] as? String {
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

    private func perform(_ step: [String: Any]) async {
        if let action = step["do"] as? String {
            switch action {
            case "listen": controller.scriptListen()
            case "stop": controller.scriptStop(clip: clip)
            case "pair": await pair()
            case "status":
                await controller.refreshStatus()
                let s = controller.status
                log("voice: status accurate \(s?.accurate?.state ?? "none") slack \(s?.canSendSlack ?? false) cloud \(s?.cloudConnected ?? false)")
            case "onboarding": controller.showOnboarding()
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
        let wait = step["wait"] as? Double ?? (step["snap"] == nil ? interval : 0)
        if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1e9)) }
        log("voice: phase \(controller.model.phase) words \(controller.model.words.count) items \(controller.model.items.count)")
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
            var accurate: String?
            if let fake = bridge as? FakeBridge {
                try? await Task.sleep(nanoseconds: 1_100_000_000)
                accurate = fake.final
            } else {
                do {
                    accurate = try await bridge.transcribe(clip, terms: cards.map(\.title))
                    log("voice: accurate \(accurate ?? "")")
                } catch {
                    log("voice: accurate failed \(error)")
                }
            }
            settle(FinalTranscript.choose(accurate: accurate, live: model.transcript.text))
        }
    }
}
