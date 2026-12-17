import Foundation

struct BridgeHealth: Decodable {
    var contract: Int?
    var updater: Bool?

    func connection(paired: Bool, needs: Int = 3) -> VoiceConnection {
        if (contract ?? 1) < needs { return .old }
        return paired ? .connected : .disconnected
    }
}

enum VoiceConnection: String {
    case checking, disconnected, offline, old, connected, unavailable, updating

    var words: String {
        switch self {
        case .checking: return "Checking the bridge…"
        case .disconnected: return "Connect the Mac app separately, even if your browser is connected."
        case .offline: return "Can’t reach the bridge. Start it on this Mac, then retry."
        case .old: return "Voice needs a newer bridge."
        case .connected: return "Connected"
        case .unavailable: return "Couldn’t check voice status. Try again."
        case .updating: return "Updating the bridge…"
        }
    }
}

enum Conversation {
    static let outside = "That’s outside my current scope."
    static let noted = outside + " I’ve noted it for consideration in a future version."

    static func local(_ raw: String) -> String? {
        var words = Words.split(raw.lowercased()).map(Words.key).filter { !$0.isEmpty }
        if ["hey", "hi", "hello"].contains(words.first ?? "") { words.removeFirst() }
        switch words.joined(separator: " ") {
        case "how are you", "how are you doing", "how are you today", "how's it going", "how is it going",
             "how do you feel", "what's up", "whats up", "how are things":
            return "Good, what can I help you do?"
        case "", "there", "good morning", "good evening", "good afternoon": return "Hi! What can I help you do?"
        case "thanks", "thank you", "thanks a lot": return "You’re welcome!"
        case "are you there", "can you hear me": return "Yes! What can I help you do?"
        case "what can you do", "what can you help me with": return "I can add tasks and notes, check your board, or draft Slack messages."
        default: return nil
        }
    }

    // An older intent endpoint may return no action for a message with no body.
    static func emptyDraft(_ raw: String) -> VoiceAction? {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        guard let lead = text.range(of: #"^(?:please )?send (?:a )?(?:text|message|slack message) to "#,
                                    options: [.regularExpression, .caseInsensitive]) else { return nil }
        let name = String(text[lead.upperBound...])
        guard name.range(of: #"^@?[\p{L}’'-]+(?: [\p{L}’'-]+){0,2}$"#, options: .regularExpression) != nil,
              !Words.split(name.lowercased()).contains(where: { ["saying", "that", "and", "about"].contains($0) }) else { return nil }
        return .slack(to: Recipient(kind: "user", ids: [], labels: [], unresolved: [name]), text: "")
    }
}

/// Only app-owned category names ever reach disk or the clipboard. A free-form bridge label is never a display string.
struct FeatureRequests: Equatable {
    private(set) var counts: [String: Int] = [:]
    private static let categories = [
        "Calendar", "Email", "Reminders", "Weather", "Web search", "Music", "Phone calls", "Text messages",
        "Files", "Translation", "Navigation", "Timers", "Alarms", "Travel booking", "Automation", "Other requests",
    ]

    static func category(_ hint: String) -> String {
        let words = Set(hint.lowercased().split { !$0.isLetter }.map(String.init))
        if !words.isDisjoint(with: ["calendar", "meetings", "meeting", "scheduling"]) { return "Calendar" }
        if !words.isDisjoint(with: ["mail", "emails"]) { return "Email" }
        if words.contains("file") { return "Files" }
        if !words.isDisjoint(with: ["sms", "texting"]) { return "Text messages" }
        if !words.isDisjoint(with: ["search", "browse", "web"]) { return "Web search" }
        return categories.first { words.contains($0.lowercased().components(separatedBy: " ").first!) } ?? "Other requests"
    }

    var labels: [String] { counts.keys.sorted() }
    var export: String { labels.map { "\($0): \(counts[$0] ?? 0)" }.joined(separator: "\n") }

    init(data: Data? = nil) {
        if let data, let saved = try? JSONDecoder().decode([String: Int].self, from: data) {
            counts = saved.filter { Self.categories.contains($0.key) && $0.value > 0 && $0.value < Int.max }
        }
    }

    mutating func record(_ hint: String, store: HistoryStore) -> Bool {
        var next = counts
        next[Self.category(hint), default: 0] += 1
        guard let data = try? JSONEncoder().encode(next), store.write(data, to: store.requestsFile) else { return false }
        counts = next
        return true
    }
}

extension Person {
    /// Prefer exact and single-edit spellings, keeping the bridge's order within each tier.
    static func ranked(_ people: [Person], query: String) -> [Person] {
        func key(_ value: String) -> String {
            value.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
                .trimmingCharacters(in: CharacterSet(charactersIn: "@ "))
        }
        let q = key(query)
        func rank(_ person: Person) -> Int {
            let name = key(person.label)
            if name == q { return 0 }
            let last = String(name.split(separator: " ").last ?? "")
            if last == q { return 1 }
            if [name, last].contains(where: { oneEdit($0, q) }) { return 2 }
            return name.hasPrefix(q) ? 3 : 4
        }
        var seen = Set<String>()
        return people.filter { !$0.id.isEmpty && seen.insert($0.id).inserted }.sorted { rank($0) < rank($1) }
    }

    private static func oneEdit(_ a: String, _ b: String) -> Bool {
        guard abs(a.count - b.count) <= 1 else { return false }
        let n = zip(a, b).prefix(while: ==).count
        return a.dropFirst(n + (a.count >= b.count ? 1 : 0)) == b.dropFirst(n + (b.count >= a.count ? 1 : 0))
    }
}
