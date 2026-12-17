// Live words and the settle to the final text (D-187). Pure: no AppKit, so mac/test-unit.sh covers it.
import Foundation

/// One word on screen. Its `id` stays the same while the word stays put, so only new or changed words animate.
struct LiveWord: Equatable, Identifiable {
    let id: Int
    var text: String
    /// Primary color once the final text has settled it.
    var isFinal = false
    /// The live word a correction cross-fades from, in the same place.
    var replaced: String?
}

enum Words {
    static func split(_ text: String) -> [String] {
        text.split(whereSeparator: { $0.isWhitespace }).map(String.init)
    }

    /// The comparison key: lowercased letters, digits, and apostrophes, so "Sam," matches "sam". A word that is only
    /// punctuation keys as itself.
    static func key(_ word: String) -> String {
        let folded = word.lowercased().replacingOccurrences(of: "\u{2019}", with: "'")
        let kept = String(folded.filter { $0.isLetter || $0.isNumber || $0 == "'" })
        return kept.isEmpty ? folded : kept
    }

    /// Index pairs of a longest common subsequence of `a` and `b` under `same`. Long inputs fall back to the shared
    /// prefix and suffix, which is what changes between two hypotheses anyway.
    static func align(_ a: [String], _ b: [String], same: (String, String) -> Bool) -> [(Int, Int)] {
        let n = a.count, m = b.count
        if n == 0 || m == 0 { return [] }
        if n * m > 250_000 {
            var pairs: [(Int, Int)] = []
            var i = 0
            while i < min(n, m) && same(a[i], b[i]) { pairs.append((i, i)); i += 1 }
            var tail: [(Int, Int)] = []
            var x = n - 1, y = m - 1
            while x >= i && y >= i && same(a[x], b[y]) { tail.append((x, y)); x -= 1; y -= 1 }
            return pairs + tail.reversed()
        }
        var table = [[Int]](repeating: [Int](repeating: 0, count: m + 1), count: n + 1)
        for i in stride(from: n - 1, through: 0, by: -1) {
            for j in stride(from: m - 1, through: 0, by: -1) {
                table[i][j] = same(a[i], b[j]) ? table[i + 1][j + 1] + 1 : max(table[i + 1][j], table[i][j + 1])
            }
        }
        var pairs: [(Int, Int)] = []
        var i = 0, j = 0
        while i < n && j < m {
            if same(a[i], b[j]) { pairs.append((i, j)); i += 1; j += 1 }
            else if table[i + 1][j] >= table[i][j + 1] { i += 1 }
            else { j += 1 }
        }
        return pairs
    }
}

/// What a settle changed, for VoiceOver and the tests.
struct SettleSummary: Equatable {
    var matched = 0
    var corrected = 0
    var inserted = 0
    var removed = 0
}

/// The transcript on screen: live hypotheses diffed word by word, then the final text aligned onto them.
struct LiveTranscript {
    private(set) var words: [LiveWord] = []
    private var nextID = 0

    var text: String { words.map(\.text).joined(separator: " ") }

    private mutating func newID() -> Int {
        defer { nextID += 1 }
        return nextID
    }

    /// A new live hypothesis. Words that are still there, exactly, keep their ids (settled, no animation); new or
    /// changed words get new ids (they fade in and rise). Returns how many words were new.
    @discardableResult
    mutating func update(_ hypothesis: String) -> Int {
        let next = Words.split(hypothesis)
        let old = words.map(\.text)
        let pairs = Words.align(old, next, same: ==)
        var match = [Int: Int]()
        for (i, j) in pairs { match[j] = i }
        var added = 0
        words = next.enumerated().map { j, text in
            if let i = match[j] { return LiveWord(id: words[i].id, text: text) }
            added += 1
            return LiveWord(id: newID(), text: text)
        }
        return added
    }

    /// The final text replaces the live words. Words that match (ignoring case and punctuation) keep their place and
    /// turn primary; a corrected word takes the place of the live word it replaces and cross-fades; extra final words
    /// are inserted, and live words with no counterpart leave.
    @discardableResult
    mutating func settle(final: String) -> SettleSummary {
        let next = Words.split(final)
        let old = words
        let pairs = Words.align(old.map { Words.key($0.text) }, next.map(Words.key), same: ==)
        var summary = SettleSummary()
        var result: [LiveWord] = []
        var i = 0, j = 0
        func gap(until oi: Int, _ nj: Int) {
            let liveGap = Array(old[i..<oi])
            let finalGap = Array(next[j..<nj])
            for (k, text) in finalGap.enumerated() {
                if k < liveGap.count {
                    let live = liveGap[k]
                    result.append(LiveWord(id: live.id, text: text, isFinal: true, replaced: live.text == text ? nil : live.text))
                    summary.corrected += 1
                } else {
                    result.append(LiveWord(id: newID(), text: text, isFinal: true))
                    summary.inserted += 1
                }
            }
            summary.removed += max(0, liveGap.count - finalGap.count)
        }
        for (oi, nj) in pairs {
            gap(until: oi, nj)
            let live = old[oi]
            result.append(LiveWord(id: live.id, text: next[nj], isFinal: true, replaced: live.text == next[nj] ? nil : live.text))
            summary.matched += 1
            i = oi + 1
            j = nj + 1
        }
        gap(until: old.count, next.count)
        words = result
        return summary
    }

    mutating func reset() {
        words = []
    }
}
