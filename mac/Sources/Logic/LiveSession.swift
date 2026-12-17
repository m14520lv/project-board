// Live engines, the switch to the on-device engine when the cloud one falls back, and the choice of final text
// (D-187). Engines here are protocols, so the tests run fakes; the real ones are in Engines.swift.
import Foundation

enum LiveEvent: Equatable {
    /// The whole hypothesis so far (not a delta).
    case partial(String)
    /// The engine's last word after `stop()`.
    case final(String)
    /// The engine can't go on (quota used up, a 402/403, the network): switch to the fallback.
    case fallback(String)
    case failed(String)
}

protocol LiveEngine: AnyObject {
    /// A generic code name ("apple", "cloud live"); the footer's words come from the bridge's labels.
    var name: String { get }
    func start(context: [String], onEvent: @escaping (LiveEvent) -> Void)
    /// 16 kHz mono 16-bit samples, in order.
    func feed(_ samples: [Int16])
    /// No more audio. The engine answers with `.final` (or `.failed`).
    func stop()
    /// Drop everything; no more events.
    func cancel()
    /// The board field being dictated into (`field_type`, `field_label`), for an engine that formats for it.
    func setField(_ field: [String: String])
}

extension LiveEngine {
    func setField(_ field: [String: String]) {}
}

protocol FinalEngine: AnyObject {
    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String
}

struct Hypothesis: Equatable {
    var text: String
    var engine: String
}

/// One recording's live transcription. Keeps the whole clip (in memory only) so a fallback engine can replay it and
/// the accurate pass can have it. Every method and callback runs on `queue`.
final class LiveSession: @unchecked Sendable {
    let queue: DispatchQueue
    private(set) var clip: [Int16] = []
    private(set) var engine: LiveEngine?
    private(set) var lastText = ""
    private(set) var switched: String?
    private let makeFallback: () -> LiveEngine?
    private let context: [String]
    private let onHypothesis: (Hypothesis) -> Void
    private let onSwitch: (String, String) -> Void
    private var generation = 0
    private var stopping = false
    private var done: ((String) -> Void)?
    private var field: [String: String]?

    init(primary: LiveEngine?, fallback: @escaping () -> LiveEngine?, context: [String], queue: DispatchQueue,
         onHypothesis: @escaping (Hypothesis) -> Void, onSwitch: @escaping (_ engine: String, _ reason: String) -> Void = { _, _ in })
    {
        self.engine = primary
        self.makeFallback = fallback
        self.context = context
        self.queue = queue
        self.onHypothesis = onHypothesis
        self.onSwitch = onSwitch
    }

    func start() {
        guard let engine else { return fallBack("no_engine") }
        begin(engine)
    }

    private func begin(_ engine: LiveEngine) {
        generation += 1
        let mine = generation
        engine.start(context: context) { [weak self] event in
            guard let self else { return }
            self.queue.async { if mine == self.generation { self.handle(event) } }
        }
    }

    /// Tells the engine, and any engine it falls back to, which board field the words are for.
    func setField(_ field: [String: String]) {
        self.field = field
        engine?.setField(field)
    }

    func feed(_ samples: [Int16]) {
        guard !stopping else { return }
        clip.append(contentsOf: samples)
        engine?.feed(samples)
    }

    private func handle(_ event: LiveEvent) {
        switch event {
        case .partial(let text):
            lastText = text
            onHypothesis(Hypothesis(text: text, engine: engine?.name ?? ""))
        case .final(let text):
            if !text.isEmpty { lastText = text }
            finish()
        case .fallback(let reason), .failed(let reason):
            fallBack(reason)
        }
    }

    /// Switches to the on-device engine once, replaying the clip so far; it starts over from the first word, so its
    /// hypotheses replace the old engine's.
    private func fallBack(_ reason: String) {
        engine?.cancel()
        guard switched == nil, let next = makeFallback() else {
            engine = nil
            generation += 1
            return finish()
        }
        switched = reason
        engine = next
        onSwitch(next.name, reason)
        begin(next)
        if let field { next.setField(field) }
        if !clip.isEmpty { next.feed(clip) }
        if stopping { next.stop() }
    }

    /// Ends the audio and calls back once with the live engine's final text, or the last hypothesis after `timeout`.
    func stop(timeout: TimeInterval = 4, completion: @escaping (String) -> Void) {
        done = completion
        stopping = true
        guard let engine else { return finish() }
        engine.stop()
        queue.asyncAfter(deadline: .now() + timeout) { [weak self] in self?.finish() }
    }

    private func finish() {
        guard stopping, let done else { return }
        self.done = nil
        generation += 1
        done(lastText)
    }

    func cancel() {
        generation += 1
        engine?.cancel()
        engine = nil
        done = nil
        clip = []
    }
}

enum TranscriptSource: String, Equatable {
    /// The accurate pass on the bridge.
    case accurate
    /// The live engine's own final text: "Quick transcript".
    case quick
}

struct FinalTranscript: Equatable {
    var text: String
    var source: TranscriptSource

    /// Accurate text when there is any, else the live engine's final text.
    static func choose(accurate: String?, live: String) -> FinalTranscript {
        if let accurate = accurate?.trimmingCharacters(in: .whitespacesAndNewlines), !accurate.isEmpty {
            return FinalTranscript(text: accurate, source: .accurate)
        }
        return FinalTranscript(text: live.trimmingCharacters(in: .whitespacesAndNewlines), source: .quick)
    }
}

struct TimedOut: Error {}

func withTimeout<T>(_ seconds: TimeInterval, _ work: @escaping () async throws -> T) async throws -> T {
    try await withThrowingTaskGroup(of: T.self) { group in
        group.addTask { try await work() }
        group.addTask {
            try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
            throw TimedOut()
        }
        defer { group.cancelAll() }
        guard let first = try await group.next() else { throw TimedOut() }
        return first
    }
}

extension LiveSession {
    func stop(timeout: TimeInterval = 4) async -> String {
        await withCheckedContinuation { cont in
            queue.async { self.stop(timeout: timeout) { cont.resume(returning: $0) } }
        }
    }

    var clipSnapshot: [Int16] { queue.sync { clip } }

    /// Stops the live engine and runs the accurate pass on the whole clip at the same time; accurate text wins.
    func finishTranscript(accurate: FinalEngine?, terms: [String], accurateTimeout: TimeInterval = 15) async -> FinalTranscript {
        let samples = clipSnapshot
        async let live = stop()
        var best: String?
        if let accurate, !samples.isEmpty {
            best = try? await withTimeout(accurateTimeout) { try await accurate.transcribe(samples, terms: terms) }
        }
        return FinalTranscript.choose(accurate: best, live: await live)
    }
}
