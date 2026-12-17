// The answer to a spoken question (§20.6) and the recent transcripts (§20.9), as glass cards under the bubble. Both
// show text only; an answer's refs are links that jump to the card or item on the board.
import SwiftUI

struct AnswerCardView: View {
    var answer: AskAnswer
    @ObservedObject var model: VoiceModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "text.bubble").foregroundStyle(.secondary)
                Text("From your board").font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
                Spacer(minLength: 6)
                IconButton(icon: "doc.on.doc", label: "Copy answer") { model.actions?.copy(answer.answer) }
            }
            Text(answer.answer)
                .font(.system(size: 15))
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
            if !answer.refs.isEmpty {
                FlowLayout(spacing: 6, lineSpacing: 6) {
                    ForEach(answer.refs) { ref in RefChip(ref: ref, model: model) }
                }
            }
        }
        .padding(PanelMetrics.padding)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One card or item the answer names: its words, the card it's on, and an arrow that says it opens the board.
struct RefChip: View {
    var ref: AskRef
    @ObservedObject var model: VoiceModel
    @State private var hover = false

    var body: some View {
        Button { model.actions?.jump(ref) } label: {
            HStack(spacing: 5) {
                Text(ref.label).foregroundStyle(.primary).lineLimit(1)
                if let card = ref.cardTitle {
                    Text("· \(card)").foregroundStyle(.secondary).lineLimit(1)
                }
                Image(systemName: "arrow.up.right").font(.system(size: 9, weight: .semibold)).foregroundStyle(.secondary)
            }
            .font(.system(size: 12))
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(Capsule().fill(Color.primary.opacity(hover ? 0.1 : 0.06)))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
        .help("Show on the board")
        .accessibilityLabel(ref.cardTitle.map { "\(ref.label), on \($0). Show on the board" } ?? "\(ref.label). Show on the board")
    }
}

struct HistoryView: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Label("Recent", systemImage: "clock.arrow.circlepath")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                Text("On this Mac only").font(.system(size: 11)).foregroundStyle(.tertiary)
                Spacer(minLength: 8)
                if !model.history.isEmpty {
                    Button("Clear all") { model.actions?.clearHistory() }
                        .buttonStyle(.plain)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6)
                }
                CloseButton(model: model)
            }
            if !model.historyOn {
                Text("History is off. Turn it on in Voice Settings to keep your last 20 transcripts here.")
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else if model.history.isEmpty {
                Text("Nothing yet. Your last 20 transcripts show here, kept only on this Mac.")
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(model.history) { entry in
                            HistoryRow(entry: entry, actions: model.actions)
                            if entry.id != model.history.last?.id { Divider().opacity(0.5) }
                        }
                    }
                }
                .frame(maxHeight: 360)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct HistoryRow: View {
    var entry: HistoryEntry
    weak var actions: PanelActions?

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(entry.text)
                    .font(.system(size: 13))
                    .foregroundStyle(.primary)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                Text(entry.at, format: .relative(presentation: .named))
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            HStack(spacing: 2) {
                IconButton(icon: "doc.on.doc", label: "Copy") { actions?.copy(entry.text) }
                IconButton(icon: "arrow.uturn.forward", label: "Use again") { actions?.reuse(entry.id) }
                IconButton(icon: "trash", label: "Delete") { actions?.deleteHistory(entry.id) }
            }
        }
        .padding(.vertical, 8)
    }
}

struct IconButton: View {
    var icon: String
    var label: String
    var action: () -> Void
    @State private var hover = false

    var body: some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 12, weight: .medium))
                .frame(width: 26, height: 26)
                .background(Circle().fill(Color.primary.opacity(hover ? 0.08 : 0)))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(.secondary)
        .onHover { hover = $0 }
        .help(label)
        .accessibilityLabel(label)
    }
}

struct CloseButton: View {
    @ObservedObject var model: VoiceModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button { model.actions?.close() } label: {
            Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)).frame(width: 22, height: 22)
        }
        .buttonStyle(.plain)
        .foregroundStyle(.secondary)
        .background(Circle().fill(Color.primary.opacity(0.06)))
        .overlay {
            if let deadline = model.countdown {
                TimelineView(.periodic(from: .now, by: reduceMotion ? 1 : 0.1)) { context in
                    Circle().trim(from: 0, to: max(0, min(1, deadline.timeIntervalSince(context.date) / 30)))
                        .stroke(Color.secondary.opacity(0.55), lineWidth: 1.5)
                        .rotationEffect(.degrees(-90))
                }
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
        }
        .help(model.countdown == nil ? "Close" : "Close · Dismisses after 30 seconds of inactivity")
        .accessibilityLabel("Close")
        .accessibilityHint(model.countdown == nil ? "" : "Closes after 30 seconds of inactivity.")
    }
}
