// Asking the board, dictating into a board field, and replies in a thread (§20.6–§20.8): the parts that are plain
// logic, so the unit tests cover them without a panel, a page, or a bridge.
import Foundation

/// Whether a final transcript is a question about the board rather than something to do. Clear questions go straight
/// to `POST /voice/ask`; anything else goes to intent, which can still mark it a question.
enum Question {
    private static let leads: Set<String> = [
        "what", "what's", "whats", "when", "when's", "which", "who", "who's", "whose", "where", "where's", "why", "how", "how's",
        "is", "are", "am", "do", "does", "did", "have", "has", "had", "should", "any", "anything",
    ]
    private static let modals: Set<String> = ["can", "could", "will", "would"]
    /// "Tell Sam …", "add …", "remind me …": a request, even when it ends in a question mark.
    private static let requests: Set<String> = [
        "tell", "add", "remind", "send", "message", "reply", "respond", "note", "draft", "write", "ask", "ping", "dm", "post", "put",
        "make", "create", "set", "schedule", "move", "mark", "change", "text", "slack",
    ]

    static func isQuestion(_ raw: String) -> Bool {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let words = Words.split(text.lowercased()).map(Words.key)
        guard let first = words.first, Conversation.local(raw) == nil else { return false }
        // A question mark alone isn't a reason to share the board. Let intent classify ambiguous questions.
        let boardWords: Set<String> = ["board", "cards", "card", "due", "overdue", "late", "tasks", "task", "to-dos",
                                       "todo", "todos", "promise", "promised", "commitments", "deadline", "deadlines",
                                       "plan", "planned", "assigned", "priorities", "status", "projects", "project", "notes"]
        guard !boardWords.isDisjoint(with: words) || text.lowercased().contains("next week")
            || text.lowercased().contains("on my plate") else { return false }
        if requests.contains(first) { return false }
        if modals.contains(first) {
            // "Can you tell Sam …" asks for something to be done; "Can I see what's due" is a question only with "?".
            if words.count > 2, words[1] == "you", requests.contains(words[2]) { return false }
            return text.hasSuffix("?")
        }
        if leads.contains(first) { return true }
        return text.hasSuffix("?") && !words.contains(where: { requests.contains($0) })
    }
}

/// One card or item an answer refers to; the panel shows it as a link that jumps to it on the board.
struct AskRef: Decodable, Equatable, Identifiable {
    var cardId: String
    var itemId: String?
    var label: String
    var cardTitle: String?

    var id: String { cardId + ":" + (itemId ?? "") }
    /// What `__pbVoice.jump` takes.
    var json: [String: Any] { ["cardId": cardId, "itemId": itemId ?? NSNull()] }
}

/// `POST /voice/ask`'s answer: text only, and refs the bridge checked against the snapshot. A ref the app can't read is
/// dropped, never fatal.
struct AskAnswer: Decodable, Equatable {
    var answer: String
    var refs: [AskRef]

    private struct Lossy: Decodable {
        var value: AskRef?
        init(from decoder: Decoder) throws { value = try? AskRef(from: decoder) }
    }
    private enum Keys: String, CodingKey { case answer, refs }

    init(answer: String, refs: [AskRef]) { self.answer = answer; self.refs = refs }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        answer = try c.decode(String.self, forKey: .answer)
        refs = Array((try c.decodeIfPresent([Lossy].self, forKey: .refs) ?? []).compactMap(\.value).prefix(5))
    }
}

/// The board text field that had focus when the shortcut was pressed (`__pbVoice.focusedField()`).
struct DictationField: Equatable {
    static let kinds: Set<String> = ["item", "title", "status", "note", "draft", "search", "quickadd", "text"]
    var kind: String
    var label: String

    init?(kind: String, label: String) {
        let label = label.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Self.kinds.contains(kind), !label.isEmpty else { return nil }
        self.kind = kind
        self.label = String(label.prefix(60))
    }

    init?(_ json: Any?) {
        guard let d = json as? [String: Any], let kind = d["kind"] as? String, let label = d["label"] as? String else { return nil }
        self.init(kind: kind, label: label)
    }

    /// The cloud live engine's `field_type`, so it formats for the field: short form entries, longer prose, a search.
    var contextType: String {
        switch kind {
        case "item", "title", "quickadd": return "form"
        case "status", "draft": return "document"
        case "note": return "comment"
        case "search": return "search"
        default: return "unknown"
        }
    }

    /// What `WS /voice/live` takes in its `context` message beside the dictionary.
    var context: [String: String] { ["field_type": contextType, "field_label": label] }
}

/// A thread reply's original message, as the bridge found it. The preview is shown, never kept.
struct SlackThread: Decodable, Equatable {
    var channel: String
    var ts: String
    var preview: String
    var from: String?
}
