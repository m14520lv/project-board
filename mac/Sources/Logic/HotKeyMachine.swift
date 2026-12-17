// The voice shortcut's state machine (D-187): hold to talk, tap once with a silence stop, and Esc. Pure, so the tests
// drive it with made-up times.
import Foundation

enum TalkMode: String, Codable, CaseIterable {
    /// Recording stops when the key is let go. A quick tap (under `quickTap`) latches into tap behavior instead.
    case hold
    /// One press starts; it stops after `silenceStop` of quiet once speech was heard, or at the next press.
    case tap
}

enum HotKeyEvent: Equatable {
    case down(TimeInterval)
    case up(TimeInterval)
    case escape
    /// Another key while a modifier-only shortcut is held: the person is typing (⌥E, say), not talking.
    case otherKey(TimeInterval)
    case speech(TimeInterval)
    case tick(TimeInterval)
}

enum StopReason: String, Equatable {
    case released, silence, tappedAgain, maxLength
}

enum CancelReason: String, Equatable {
    case escape, nothingHeard, typing
}

enum HotKeyAction: Equatable {
    case start
    case stop(StopReason)
    case cancel(CancelReason)
}

struct HotKeyMachine {
    enum State: Equatable {
        case idle
        case holding(since: TimeInterval)
        case latched(since: TimeInterval)
    }

    var mode: TalkMode
    var quickTap: TimeInterval = 0.35
    var silenceStop: TimeInterval = 1.5
    var nothingHeard: TimeInterval = 8
    var maxLength: TimeInterval = 300
    private(set) var state: State = .idle
    private var lastSpeech: TimeInterval?

    init(mode: TalkMode) { self.mode = mode }

    var isRecording: Bool { state != .idle }

    /// Starts without a key press (the menu's Start voice, the board's mic button): tap behavior.
    mutating func startLatched(at t: TimeInterval) -> HotKeyAction? {
        guard state == .idle else { return nil }
        lastSpeech = nil
        state = .latched(since: t)
        return .start
    }

    mutating func handle(_ event: HotKeyEvent) -> HotKeyAction? {
        switch (state, event) {
        case (.idle, .down(let t)):
            lastSpeech = nil
            state = mode == .hold ? .holding(since: t) : .latched(since: t)
            return .start
        case (.idle, _):
            return nil

        case (.holding(let since), .up(let t)):
            if t - since < quickTap {
                state = .latched(since: since)
                return nil
            }
            return finish(.stop(.released))
        case (.holding(let since), .otherKey(let t)):
            return t - since < quickTap ? finish(.cancel(.typing)) : nil
        case (.latched, .down):
            return finish(.stop(.tappedAgain))
        case (.latched, .up), (.latched, .otherKey), (.holding, .down):
            return nil

        case (_, .escape):
            return finish(.cancel(.escape))
        case (_, .speech(let t)):
            lastSpeech = t
            return nil
        case (.holding(let since), .tick(let t)):
            return t - since >= maxLength ? finish(.stop(.maxLength)) : nil
        case (.latched(let since), .tick(let t)):
            if t - since >= maxLength { return finish(.stop(.maxLength)) }
            if let heard = lastSpeech {
                return t - heard >= silenceStop ? finish(.stop(.silence)) : nil
            }
            return t - since >= nothingHeard ? finish(.cancel(.nothingHeard)) : nil
        }
    }

    private mutating func finish(_ action: HotKeyAction) -> HotKeyAction {
        state = .idle
        lastSpeech = nil
        return action
    }
}

/// Energy-based speech detection on 16 kHz frames, with a noise floor that follows the room, plus a smoothed 0…1 level
/// for the panel's edge glow.
struct SilenceDetector {
    private(set) var floor: Double = -60
    private(set) var level: Double = 0
    private var above = 0

    /// RMS of 16-bit samples in dBFS (−100 for silence).
    static func decibels(_ samples: [Int16]) -> Double {
        guard !samples.isEmpty else { return -100 }
        var sum = 0.0
        for s in samples {
            let v = Double(s) / 32768
            sum += v * v
        }
        let rms = (sum / Double(samples.count)).squareRoot()
        return rms > 0 ? max(-100, 20 * log10(rms)) : -100
    }

    var threshold: Double { max(floor + 12, -48) }

    /// One frame's level. True once two frames in a row are above the threshold.
    mutating func feed(decibels db: Double) -> Bool {
        if db < threshold {
            floor = floor * 0.95 + db * 0.05
            above = 0
        } else {
            floor = min(floor + 0.05, -30)
            above += 1
        }
        let target = min(1, max(0, (db + 60) / 45))
        level += (target - level) * (target > level ? 0.6 : 0.15)
        return above >= 2
    }
}
