// The last 20 transcripts, on this Mac only (§20.9, D-193): a file in Application Support that only this user can read,
// left out of backups, never synced, and never sent anywhere. Turning history off deletes it.
import Foundation

struct HistoryEntry: Codable, Equatable, Identifiable {
    var id: UUID
    var text: String
    var at: Date
}

/// The list itself: newest first, at most `limit`, no empty text, and saying the same thing again moves it to the top.
struct TranscriptHistory: Equatable {
    static let limit = 20
    static let maxText = 4000
    private(set) var entries: [HistoryEntry] = []

    init(_ entries: [HistoryEntry] = []) {
        self.entries = Array(entries.filter { !$0.text.isEmpty }.sorted { $0.at > $1.at }.prefix(Self.limit))
    }

    @discardableResult
    mutating func add(_ raw: String, at: Date = Date(), id: UUID = UUID()) -> HistoryEntry? {
        let text = String(raw.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.maxText))
        guard !text.isEmpty else { return nil }
        entries.removeAll { $0.text == text }
        let entry = HistoryEntry(id: id, text: text, at: at)
        entries.insert(entry, at: 0)
        if entries.count > Self.limit { entries.removeLast(entries.count - Self.limit) }
        return entry
    }

    mutating func remove(_ id: UUID) { entries.removeAll { $0.id == id } }
    mutating func clear() { entries = [] }

    func encoded() -> Data {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        return (try? enc.encode(entries)) ?? Data("[]".utf8)
    }

    /// A file that doesn't parse reads as empty rather than failing.
    static func decode(_ data: Data) -> TranscriptHistory {
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        return TranscriptHistory((try? dec.decode([HistoryEntry].self, from: data)) ?? [])
    }
}

/// Reads and writes the history file. The folder is 0700 and the file 0600 from the moment it exists (written to a
/// temporary file created 0600, then renamed over), and both are excluded from backups.
final class HistoryStore {
    let folder: URL
    var file: URL { folder.appendingPathComponent("history.json") }
    var requestsFile: URL { folder.appendingPathComponent("requests.json") }
    private let fm = FileManager.default

    init(folder: URL) { self.folder = folder }

    /// `~/Library/Application Support/<bundle id>/Voice`.
    static func standard(bundleID: String) -> HistoryStore {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        return HistoryStore(folder: base.appendingPathComponent(bundleID).appendingPathComponent("Voice"))
    }

    func load() -> TranscriptHistory {
        guard let data = fm.contents(atPath: file.path) else { return TranscriptHistory() }
        return TranscriptHistory.decode(data)
    }

    @discardableResult
    func save(_ history: TranscriptHistory) -> Bool {
        if history.entries.isEmpty {
            delete()
            return true
        }
        return write(history.encoded(), to: file)
    }

    func write(_ data: Data, to file: URL) -> Bool {
        do {
            try fm.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder.path)
            exclude(folder)
            let temp = folder.appendingPathComponent(".history-\(UUID().uuidString).tmp")
            defer { try? fm.removeItem(at: temp) }
            guard fm.createFile(atPath: temp.path, contents: data, attributes: [.posixPermissions: 0o600]) else { return false }
            if fm.fileExists(atPath: file.path) {
                _ = try fm.replaceItemAt(file, withItemAt: temp)
            } else {
                try fm.moveItem(at: temp, to: file)
            }
            try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
            exclude(file)
            return true
        } catch {
            return false
        }
    }

    func delete() {
        try? fm.removeItem(at: file)
    }

    private func exclude(_ url: URL) {
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var u = url
        try? u.setResourceValues(values)
    }
}
