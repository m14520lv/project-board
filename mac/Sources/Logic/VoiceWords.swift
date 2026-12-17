// The bridge's short codes in words (D-187). The bridge answers voice and Slack calls with codes (`not_allowed`,
// `invalid_key`, `disk_space`…); the panel and Voice Settings never show a code itself. Provider names come only from
// the bridge's `labels`, so nothing here names one.
import Foundation

enum VoiceWords {
    /// `POST /slack/send` answered `{ ok: false, reason }`.
    static func sendFailure(_ reason: String?) -> String {
        switch reason {
        case "not_allowed": return "Your Slack access can’t post this. Copy it and send it in Slack."
        case "not_postable": return "Slack won’t take a message there. Copy it and send it in Slack."
        case "needs_connect": return "Connect Slack on the bridge first, or copy it and send it in Slack."
        case "rate_limited": return "Slack asked to slow down. Try again in a moment, or copy it and send it in Slack."
        default: return "Slack didn’t take it. Copy it and send it in Slack."
        }
    }

    /// An HTTP error from any voice or Slack route: its `error` code (or `reason`) and status.
    static func bridgeError(_ code: String?, status: Int) -> String {
        switch code {
        case "not_ready": return "Accurate transcription isn’t ready yet."
        case "expired": return "The Allow page timed out. Click Connect to try again."
        case "not_found": return "This bridge doesn’t have that yet. Update it from Project Board’s Settings."
        case "rate_limited": return "Too many requests just now. Try again in a moment."
        case "needs_connect": return "Connect Slack on the bridge first."
        case "needs_login", "no_signin": return "The bridge needs you to sign in again. Check Project Board’s Settings."
        case "needs_network": return "The bridge can’t reach the network it needs. Check your VPN, then try again."
        case "no_access": return "The bridge can’t use that service with your access."
        case "upstream", "timeout": return "The service behind the bridge didn’t answer. Try again."
        case "too_large": return "That recording is too long. Try a shorter one."
        case "busy", "conflict": return "The bridge is busy. Try again in a moment."
        case "forbidden", "forbidden_origin": return "The bridge didn’t allow that. Connect again in Voice Settings."
        case "bad_request", "unsupported_media": return "The bridge couldn’t read that request. Update the Mac app and the bridge."
        default: return status >= 500 ? "The bridge had a problem. Try again." : "The bridge couldn’t do that."
        }
    }

    /// Why a cloud key was refused (`POST /voice/speechify/key`), or stopped working (`live.speechify.error`).
    static func cloudKey(_ reason: String?) -> String {
        switch reason {
        case "bad_key": return "That doesn’t look like an API key. Copy the whole key and paste it again."
        case "invalid_key": return "The key wasn’t accepted. Check you copied all of it, or create a new one."
        case "insufficient_scope": return "The key can’t use dictation. Create one with the audio:dictation scope."
        case "no_dictation_access", "no_access": return "That workspace doesn’t include dictation. Use another workspace’s key."
        case "payment_required": return "The workspace’s balance or spend cap is used up. Check its billing."
        case "network": return "Couldn’t reach the service to check the key. Check your connection."
        case "keychain": return "Couldn’t save the key in your keychain. Unlock it in Keychain Access, then try again."
        case "rate_limited": return "The service asked to slow down. Try again in a minute."
        default: return "The key couldn’t be checked just now. Try again in a minute."
        }
    }

    /// The accurate model's download `error`.
    static func model(_ code: String?) -> String {
        switch code {
        case "disk_space": return "Not enough free space for the download (about 3 GB). Free some up, then try again."
        case "no_registry", "runtime_failed": return "The voice runtime didn’t install. Run the bridge’s setup again, or ask whoever shared it."
        case "verify_failed": return "The download didn’t check out, so it isn’t used. Try again."
        default: return "The download didn’t finish. Try again: it picks up where it stopped."
        }
    }

    /// Why the cloud live engine handed over to this Mac's (`/voice/live` sends `{type: "fallback", reason}`).
    static func liveFallback(_ reason: String?, label: String) -> String {
        switch reason {
        case "quota": return "This month’s \(label) words are used up. Using this Mac’s engine."
        case "no_key": return "No \(label) key on the bridge. Using this Mac’s engine."
        case "invalid_key", "insufficient_scope", "payment_required", "no_access":
            return "\(label) stopped working with your key. Using this Mac’s engine. See Voice Settings."
        case "rate_limited", "unavailable": return "\(label) is busy. Using this Mac’s engine."
        default: return "Lost \(label). Using this Mac’s engine."
        }
    }

    /// The accurate model's ready line: the bridge names the app whose copy it shares, and this says the rest.
    static func ready(source: String?, sharedName: String?) -> String {
        source == "shared" ? "Ready · Using \(sharedName ?? "another app")’s copy" : "Ready"
    }
}

/// A Slack message's recipients while it waits for Send. Names the bridge couldn't match stay visible as
/// "No Slack match for …" and hold Send until each is removed or replaced, so a message never quietly goes to fewer
/// people than were asked for.
struct SlackDraft: Equatable {
    var kind: String
    var ids: [String]
    var labels: [String]
    var unresolved: [String]

    init(kind: String, ids: [String], labels: [String], unresolved: [String] = []) {
        self.kind = kind; self.ids = ids; self.labels = labels; self.unresolved = unresolved
    }

    init(_ to: Recipient) { self.init(kind: to.kind, ids: to.ids, labels: to.labels, unresolved: to.unresolved ?? []) }

    static func unmatched(_ name: String) -> String { "No Slack match for \(name)" }

    func canSend(text: String) -> Bool {
        !ids.isEmpty && unresolved.isEmpty && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// What Send would say instead of sending, or nil when it can send.
    func blocker(text: String) -> String? {
        if let name = unresolved.first { return "\(Self.unmatched(name)). Remove it or add the right person." }
        if ids.isEmpty { return "Add who it goes to." }
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Write the message first." }
        return nil
    }

    mutating func remove(at index: Int) {
        guard labels.indices.contains(index) else { return }
        labels.remove(at: index)
        if ids.indices.contains(index) { ids.remove(at: index) }
        if kind != "channel" { kind = ids.count > 1 ? "users" : "user" }
    }

    mutating func dropUnresolved(at index: Int) {
        if unresolved.indices.contains(index) { unresolved.remove(at: index) }
    }

    /// Adding a person: to a channel message it becomes a direct message; it stands in for the first unmatched name.
    mutating func add(id: String, label: String) {
        if kind == "channel" {
            ids = []
            labels = []
        }
        if !ids.contains(id) {
            ids.append(id)
            labels.append(label)
        }
        if !unresolved.isEmpty { unresolved.removeFirst() }
        kind = ids.count > 1 ? "users" : "user"
    }

    /// "Change to Sam": one person, and nothing left unmatched.
    mutating func replace(id: String, label: String) {
        kind = "user"
        ids = [id]
        labels = [label]
        unresolved = []
    }

    var recipient: Recipient { Recipient(kind: kind, ids: ids, labels: labels, unresolved: unresolved.isEmpty ? nil : unresolved) }
}
