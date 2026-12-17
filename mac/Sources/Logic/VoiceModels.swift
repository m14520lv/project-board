// The bridge's voice and Slack answers (D-187), decoded leniently: a field the bridge leaves out never breaks the panel.
import Foundation

struct VoiceStatus: Decodable, Equatable {
    struct Slack: Decodable, Equatable { var canSend: Bool? }
    struct Usage: Decodable, Equatable { var sttSeconds: Double?; var costUsd: Double?; var asOf: String? }
    struct Cloud: Decodable, Equatable {
        var connected: Bool?
        var pending: Bool?
        var last4: String?
        var wordsUsed: Int?
        var wordLimit: Int?
        var resetsAt: String?
        var usage: Usage?
        var error: String?
    }
    struct Live: Decodable, Equatable { var apple: Bool?; var speechify: Cloud? }
    struct Progress: Decodable, Equatable { var bytes: Double; var total: Double }
    struct Accurate: Decodable, Equatable {
        var state: String
        var phase: String?
        var source: String?
        var progress: Progress?
        var loaded: Bool?
        var error: String?

        // Model bytes don't advance while installing the runtime or verifying the download.
        var setupLabel: String? {
            guard state == "downloading" else { return nil }
            switch phase {
            case "runtime": return "Preparing the accurate model…"
            case "verify": return "Verifying the accurate model…"
            default: return nil
            }
        }
    }
    struct Labels: Decodable, Equatable { var speechify: String?; var accurate: String?; var sharedSource: String? }

    var slack: Slack?
    var live: Live?
    var accurate: Accurate?
    var labels: Labels?

    var cloud: Cloud? { live?.speechify }
    var cloudConnected: Bool { cloud?.connected == true }

    /// Words left this month on the cloud key, when it has a budget.
    var wordsLeft: Int? {
        guard let used = cloud?.wordsUsed, let limit = cloud?.wordLimit, limit > 0 else { return nil }
        return max(0, limit - used)
    }

    /// The cloud engine can take a new recording: connected, no error, words left.
    var cloudUsable: Bool { cloudConnected && cloud?.error == nil && (wordsLeft ?? 1) > 0 }
    var accurateReady: Bool { accurate?.state == "ready" }
    var canSendSlack: Bool { slack?.canSend ?? false }
}

struct Recipient: Codable, Equatable {
    /// "user", "users", or "channel".
    var kind: String
    var ids: [String]
    var labels: [String]
    /// Spoken names the bridge couldn't match to anyone.
    var unresolved: [String]? = nil

    func confirmedSend(text: String, clientId: String, threadTs: String?) -> [String: Any]? {
        guard SlackDraft(self).canSend(text: text) else { return nil }
        var body: [String: Any] = ["to": ["kind": kind, "ids": ids, "labels": labels], "text": text,
                                   "confirmed": true, "clientId": clientId]
        if let threadTs { body["thread_ts"] = threadTs }
        return body
    }
}

enum VoiceAction: Equatable {
    /// `thread`: a reply in that thread (§20.8). `replyNotFound`: a reply was asked for but there was no message to
    /// answer, so this is a new message to that person.
    case slack(to: Recipient, text: String, thread: SlackThread? = nil, replyNotFound: String? = nil)
    case todo(cardId: String?, text: String, due: String?, repeats: String?)
    case note(cardId: String?, text: String)
    case statusDraft(cardId: String)
    /// The speaker asked about the board; `POST /voice/ask` answers it.
    case question

    var cardId: String? {
        switch self {
        case .slack, .question: return nil
        case .todo(let id, _, _, _), .note(let id, _): return id
        case .statusDraft(let id): return id
        }
    }

    /// The action as the board's `__pbVoice.apply` and the bridge take it.
    var json: [String: Any] {
        switch self {
        case .slack(let to, let text, _, _):
            return ["type": "slack_message", "to": ["kind": to.kind, "ids": to.ids, "labels": to.labels], "text": text]
        case .todo(let cardId, let text, let due, let repeats):
            var out: [String: Any] = ["type": "todo", "cardId": cardId ?? NSNull(), "text": text]
            if let due { out["due"] = due }
            if let repeats { out["repeat"] = repeats }
            return out
        case .note(let cardId, let text):
            return ["type": "note", "cardId": cardId ?? NSNull(), "text": text]
        case .statusDraft(let cardId):
            return ["type": "status_draft", "cardId": cardId]
        case .question:
            return ["type": "question"]
        }
    }
}

extension VoiceAction: Decodable {
    private enum Keys: String, CodingKey { case type, to, text, cardId, due, `repeat`, thread, replyNotFound }
    struct Unknown: Error {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        switch try c.decode(String.self, forKey: .type) {
        case "slack_message":
            self = .slack(to: try c.decode(Recipient.self, forKey: .to), text: try c.decodeIfPresent(String.self, forKey: .text) ?? "",
                          thread: try? c.decodeIfPresent(SlackThread.self, forKey: .thread),
                          replyNotFound: try? c.decodeIfPresent(String.self, forKey: .replyNotFound))
        case "todo":
            self = .todo(cardId: try c.decodeIfPresent(String.self, forKey: .cardId), text: try c.decode(String.self, forKey: .text),
                         due: try c.decodeIfPresent(String.self, forKey: .due), repeats: try c.decodeIfPresent(String.self, forKey: .repeat))
        case "note":
            self = .note(cardId: try c.decodeIfPresent(String.self, forKey: .cardId), text: try c.decode(String.self, forKey: .text))
        case "status_draft":
            self = .statusDraft(cardId: try c.decode(String.self, forKey: .cardId))
        case "question":
            self = .question
        default:
            throw Unknown()
        }
    }
}

/// `POST /voice/intent`'s answer. Actions of a type this app doesn't know yet are skipped, not fatal.
struct IntentAnswer: Decodable {
    var actions: [VoiceAction]
    var reply: String?
    var feature: String?

    init(actions: [VoiceAction], reply: String? = nil, feature: String? = nil) {
        self.actions = actions
        self.reply = reply
        self.feature = feature
    }

    private struct Lossy: Decodable {
        var value: VoiceAction?
        init(from decoder: Decoder) throws { value = try? VoiceAction(from: decoder) }
    }
    private enum Keys: String, CodingKey { case actions, reply, feature }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        actions = (try c.decodeIfPresent([Lossy].self, forKey: .actions) ?? []).compactMap(\.value)
        reply = try? c.decode(String.self, forKey: .reply)
        feature = try? c.decode(String.self, forKey: .feature)
    }
}

struct BoardCard: Codable, Equatable {
    var id: String
    var title: String

    static func intentCards(_ cards: [BoardCard]) -> [[String: String]] {
        cards.lazy.filter { $0.id.utf8.count <= 80 && $0.id.range(of: #"^[A-Za-z0-9_.:-]+\z"#, options: .regularExpression) != nil }
            .prefix(300).map { ["id": $0.id, "title": String(decoding: $0.title.utf16.prefix(200), as: UTF16.self)] }
    }
}

struct Person: Decodable, Equatable, Identifiable {
    var id: String
    var label: String
    var handle: String?

    var choice: String {
        guard let handle, !handle.isEmpty else { return label }
        return "\(label) @\(handle)"
    }

    private enum Keys: String, CodingKey { case id, label, name, realName, displayName, handle }
    init(id: String, label: String) { self.id = id; self.label = label }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        id = try c.decode(String.self, forKey: .id)
        handle = try? c.decode(String.self, forKey: .handle)
        label = try c.decodeIfPresent(String.self, forKey: .label) ?? c.decodeIfPresent(String.self, forKey: .displayName)
            ?? c.decodeIfPresent(String.self, forKey: .realName) ?? c.decodeIfPresent(String.self, forKey: .name) ?? id
    }

    /// `GET /slack/people` answers a list, or `{ people: [...] }`.
    static func decodeList(_ data: Data) -> [Person] {
        struct Wrapped: Decodable { var people: [Person]? }
        if let list = try? JSONDecoder().decode([Person].self, from: data) { return list }
        return (try? JSONDecoder().decode(Wrapped.self, from: data))?.people ?? []
    }
}

struct SlackSendResult: Decodable, Equatable {
    struct Fallback: Decodable, Equatable { var deepLink: String? }
    var ok: Bool
    var channel: String?
    var ts: String?
    /// Epoch milliseconds or an ISO date; see `undoDeadline`.
    var undoUntil: Date?
    var reason: String?
    var fallback: Fallback?

    private enum Keys: String, CodingKey { case ok, channel, ts, undoUntil, reason, fallback }
    init(ok: Bool, channel: String? = nil, ts: String? = nil, undoUntil: Date? = nil, reason: String? = nil, fallback: Fallback? = nil) {
        self.ok = ok; self.channel = channel; self.ts = ts; self.undoUntil = undoUntil; self.reason = reason; self.fallback = fallback
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        ok = try c.decodeIfPresent(Bool.self, forKey: .ok) ?? false
        channel = try c.decodeIfPresent(String.self, forKey: .channel)
        ts = try c.decodeIfPresent(String.self, forKey: .ts)
        reason = try c.decodeIfPresent(String.self, forKey: .reason)
        fallback = try c.decodeIfPresent(Fallback.self, forKey: .fallback)
        if let ms = try? c.decodeIfPresent(Double.self, forKey: .undoUntil) {
            undoUntil = Date(timeIntervalSince1970: ms > 1e11 ? ms / 1000 : ms)
        } else if let iso = try? c.decodeIfPresent(String.self, forKey: .undoUntil) {
            undoUntil = ISO8601DateFormatter.lenient(iso)
        }
    }
}

extension ISO8601DateFormatter {
    static func lenient(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }
}

/// What a spoken reply to the action cards means. The same phrases as the board's `parseSpokenCommand` (§20.1):
/// "change to Sam" picks who it goes to; "make it …" or "change the message to …" replaces the text.
enum SpokenCommand: Equatable {
    case send
    case cancel
    case change(String)
    case recipient(String)

    static func parse(_ raw: String) -> SpokenCommand? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        let words = Words.split(trimmed.lowercased()).map(Words.key)
        guard !words.isEmpty else { return nil }
        let phrase = words.joined(separator: " ")

        for lead in ["change it to", "change to"] where phrase.hasPrefix(lead + " ") {
            let name = Words.split(trimmed).dropFirst(Words.split(lead).count).joined(separator: " ")
                .trimmingCharacters(in: CharacterSet(charactersIn: "@"))
            if !name.isEmpty { return .recipient(name) }
        }

        // "make it …" / "change the message to …": keep the new text as spoken.
        let changeLead = ["change that to", "change the message to", "change the text to",
                          "make it", "make that", "make it say", "make that say", "change it so it says"]
        for lead in changeLead.sorted(by: { $0.count > $1.count }) where phrase.hasPrefix(lead + " ") {
            let leadWords = Words.split(lead).count
            let rest = Words.split(trimmed).dropFirst(leadWords).joined(separator: " ")
            if !rest.isEmpty { return .change(rest.prefix(1).uppercased() + rest.dropFirst()) }
        }

        let politeness: Set<String> = ["please", "now", "yes", "yeah", "ok", "okay", "go", "ahead", "and"]
        let core = words.filter { !politeness.contains($0) }.joined(separator: " ")
        if ["send", "send it", "send that", "send this", "send them", "send both", "send all", "send the message", "go ahead"]
            .contains(core) || phrase == "go ahead" {
            return .send
        }
        if ["cancel", "cancel it", "cancel that", "discard", "discard it", "discard that", "never mind", "nevermind", "don't send",
            "dont send", "don't send it", "stop", "no"].contains(core) {
            return .cancel
        }
        return nil
    }
}
