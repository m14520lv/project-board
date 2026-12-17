// What the voice panel shows (D-187). The controller drives it; the views only read it and call back through
// PanelActions.
import SwiftUI

enum VoicePhase: Equatable {
    case hidden, onboarding, listening, refining, review, notice
}

enum ActionState: Equatable {
    case pending
    case working
    case sent(channel: String, ts: String, until: Date)
    case done(String)
    case failed(String, link: String?)
}

struct ActionItem: Identifiable, Equatable {
    let id = UUID()
    var action: VoiceAction
    var text: String
    /// Slack recipients, editable.
    var labels: [String] = []
    var ids: [String] = []
    var kind = "user"
    /// The board card a to-do, note, or draft goes to (nil: the board's Inbox).
    var cardTitle: String?
    var state: ActionState = .pending

    var isSlack: Bool {
        if case .slack = action { return true }
        return false
    }

    /// The action with the person's edits.
    var edited: VoiceAction {
        switch action {
        case .slack: return .slack(to: Recipient(kind: kind, ids: ids, labels: labels), text: text)
        case .todo(let card, _, let due, let repeats): return .todo(cardId: card, text: text, due: due, repeats: repeats)
        case .note(let card, _): return .note(cardId: card, text: text)
        case .statusDraft: return action
        }
    }

    init(_ action: VoiceAction, cards: [BoardCard]) {
        self.action = action
        switch action {
        case .slack(let to, let text):
            self.text = text
            labels = to.labels
            ids = to.ids
            kind = to.kind
        case .todo(_, let text, _, _), .note(_, let text):
            self.text = text
        case .statusDraft:
            text = ""
        }
        if let id = action.cardId { cardTitle = cards.first { $0.id == id }?.title }
    }
}

struct Toast: Equatable {
    var text: String
    var undo: (channel: String, ts: String)?
    var until: Date

    static func == (a: Toast, b: Toast) -> Bool { a.text == b.text && a.until == b.until && a.undo?.ts == b.undo?.ts }
}

struct Notice: Equatable {
    var text: String
    var isError = false
    /// Offers Copy for the transcript when it couldn't become actions.
    var copy: String?
}

enum AccurateFooter: Equatable {
    case none
    /// The one-time quiet line: "Want more accurate text? Download".
    case nudge
    case downloading(fraction: Double, words: String)
    case paused(words: String)
}

struct Footer: Equatable {
    var engine = "On this Mac"
    var quota: String?
    var accurate: AccurateFooter = .none
}

@MainActor
protocol PanelActions: AnyObject {
    func send(_ id: UUID)
    func apply(_ id: UUID)
    func discard(_ id: UUID)
    func copy(_ text: String)
    func openSlack(_ id: UUID)
    func undo()
    func close()
    func downloadModel()
    func dismissNudge()
    func people(_ query: String) async -> [Person]
    func finishOnboarding()
    func requestMic()
    func requestSpeech()
    func openAccessibility()
}

@MainActor
final class VoiceModel: ObservableObject {
    @Published var phase: VoicePhase = .hidden
    @Published var words: [LiveWord] = []
    @Published var level: Double = 0
    @Published var source: TranscriptSource?
    @Published var items: [ActionItem] = []
    @Published var toast: Toast?
    @Published var footer = Footer()
    @Published var notice: Notice?
    @Published var engineNote: String?
    /// Listening again for "send it", "cancel", or "change to …" after the cards show.
    @Published var commandListening = false
    @Published var permissions = Permissions()
    weak var actions: PanelActions?
    var onHeight: ((CGFloat) -> Void)?

    struct Permissions: Equatable {
        var mic = "unknown"
        var speech = "unknown"
        var accessibility = false
    }

    var transcript = LiveTranscript()

    var pendingItems: [ActionItem] { items.filter { $0.state == .pending } }

    func index(_ id: UUID) -> Int? { items.firstIndex { $0.id == id } }

    func reset() {
        transcript.reset()
        words = []
        level = 0
        source = nil
        items = []
        notice = nil
        engineNote = nil
        commandListening = false
    }
}
