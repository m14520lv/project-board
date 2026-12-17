// Proposed actions as glass cards (D-187): a Slack message with editable recipients and text that sends only on Send
// (or "send it"), and to-dos, notes, and status drafts for the board card they matched.
import SwiftUI

struct ActionCardView: View {
    @Binding var item: ActionItem
    @ObservedObject var model: VoiceModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            switch item.state {
            case .sent, .done:
                EmptyView()
            default:
                content
                buttons
            }
        }
        .padding(PanelMetrics.padding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(Motion.pick(reduceMotion), value: item.state)
    }

    // MARK: Header

    private var kind: (icon: String, title: String) {
        switch item.action {
        case .slack: return item.thread == nil ? ("paperplane", "Slack message") : ("arrowshape.turn.up.left", "Reply in thread")
        case .todo: return ("checklist", "To-do")
        case .note: return ("note.text", "Note")
        case .statusDraft: return ("doc.text", "Status draft")
        case .question: return ("text.bubble", "Question")
        }
    }

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: kind.icon).foregroundStyle(.secondary)
            Text(kind.title).font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
            if !item.isSlack {
                Text("·").foregroundStyle(.tertiary)
                Text(item.cardTitle ?? "Inbox").font(.system(size: 12, weight: .semibold)).foregroundStyle(.primary).lineLimit(1)
            }
            Spacer(minLength: 6)
            stateLabel
        }
    }

    @ViewBuilder private var stateLabel: some View {
        switch item.state {
        case .pending:
            EmptyView()
        case .working:
            HStack(spacing: 6) {
                ProgressView().controlSize(.small).scaleEffect(0.7)
                Text(item.isSlack ? "Sending…" : "Adding…").font(.system(size: 12)).foregroundStyle(.secondary)
            }
        case .sent:
            Label("Sent", systemImage: "checkmark.circle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.green)
                .transition(reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.8)))
        case .done(let words):
            Label(words, systemImage: "checkmark.circle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.green)
                .transition(reduceMotion ? .opacity : .opacity.combined(with: .scale(scale: 0.8)))
        case .failed:
            Label("Not sent", systemImage: "exclamationmark.triangle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.orange)
        }
    }

    // MARK: Content

    @ViewBuilder private var content: some View {
        switch item.action {
        case .slack where item.thread != nil:
            if let thread = item.thread { ThreadQuote(thread: thread, place: item.to.labels.first) }
            messageField(placeholder: "Reply")
        case .slack:
            if let name = item.replyNotFound {
                Label("Couldn’t find a message from \(name) to reply to. This sends as a new message.", systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .labelStyle(WarningLabelStyle())
                    .fixedSize(horizontal: false, vertical: true)
            }
            RecipientsField(item: $item, model: model)
                .disabled(item.state == .working)
            messageField(placeholder: "What would you like to say?")
        case .todo:
            messageField(placeholder: "To-do")
        case .note:
            messageField(placeholder: "Note")
        case .statusDraft:
            Text("Draft an update from what’s done since the last one. It opens on the card for you to check.")
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        case .question:
            EmptyView()
        }
        if case .failed(let reason, _) = item.state {
            Text(reason).font(.system(size: 12)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        } else if item.askedToSend, item.isSlack, let blocker = item.to.blocker(text: item.text) {
            Label(blocker, systemImage: "exclamationmark.triangle.fill")
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
                .labelStyle(WarningLabelStyle())
                .fixedSize(horizontal: false, vertical: true)
                .transition(.opacity)
        }
    }

    private func messageField(placeholder: String) -> some View {
        TextField(placeholder, text: $item.text, axis: .vertical)
            .textFieldStyle(.plain)
            .font(.system(size: 14))
            .lineLimit(1...8)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(RoundedRectangle(cornerRadius: PanelMetrics.innerRadius, style: .continuous).fill(Color.primary.opacity(0.05)))
            .disabled(item.state == .working)
            .accessibilityLabel(placeholder)
    }

    // MARK: Buttons

    @ViewBuilder private var buttons: some View {
        HStack(spacing: 8) {
            if case .todo(_, _, let due, let repeats) = item.action {
                if let due { Chip(icon: "calendar", text: Format.day(due)) }
                if let repeats { Chip(icon: "repeat", text: repeats.prefix(1).uppercased() + repeats.dropFirst()) }
            }
            Spacer()
            switch (item.action, item.state) {
            case (.slack, .failed):
                Button("Discard") { model.actions?.discard(item.id) }
                Button { model.actions?.copy(item.text) } label: { Label("Copy", systemImage: "doc.on.doc") }
                Button { model.actions?.openSlack(item.id) } label: { Label("Open Slack", systemImage: "arrow.up.forward.app") }
                    .buttonStyle(PrimaryButtonStyle())
            case (.slack, _):
                Button("Discard") { model.actions?.discard(item.id) }
                Button { model.actions?.send(item.id) } label: { Label("Send", systemImage: "paperplane.fill") }
                    .buttonStyle(PrimaryButtonStyle())
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(!item.to.canSend(text: item.text) || !item.recipientQuery.isEmpty || item.state == .working)
            case (.statusDraft, _):
                Button("Discard") { model.actions?.discard(item.id) }
                Button("Draft it") { model.actions?.apply(item.id) }.buttonStyle(PrimaryButtonStyle()).disabled(item.state == .working)
            default:
                Button("Discard") { model.actions?.discard(item.id) }
                Button("Add") { model.actions?.apply(item.id) }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(item.text.trimmingCharacters(in: .whitespaces).isEmpty || item.state == .working)
            }
        }
        .buttonStyle(SecondaryButtonStyle())
        .disabled(item.state == .working)
    }
}

struct Chip: View {
    var icon: String
    var text: String
    var body: some View {
        Label(text, systemImage: icon)
            .font(.system(size: 11))
            .foregroundStyle(.secondary)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Capsule().fill(Color.primary.opacity(0.06)))
    }
}

/// "To" with removable people and a field that looks people up on the bridge.
struct RecipientsField: View {
    @Binding var item: ActionItem
    @ObservedObject var model: VoiceModel
    @State private var found: [Person] = []
    @State private var searched = ""

    private var query: String {
        let typed = item.recipientQuery.trimmingCharacters(in: .whitespaces)
        return typed.isEmpty ? item.to.unresolved.first ?? "" : typed
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            FlowLayout(spacing: 6, lineSpacing: 6) {
                Text("To").foregroundStyle(.secondary).padding(.vertical, 3)
                ForEach(Array(item.to.labels.enumerated()), id: \.offset) { index, label in
                    HStack(spacing: 4) {
                        Text(label).foregroundStyle(.primary)
                        Button { item.to.remove(at: index) } label: { Image(systemName: "xmark").font(.system(size: 8, weight: .bold)) }
                            .buttonStyle(.plain)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Remove \(label)")
                    }
                    .padding(.leading, 9)
                    .padding(.trailing, 7)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(Color.primary.opacity(0.07)))
                }
                ForEach(Array(item.to.unresolved.enumerated()), id: \.offset) { index, name in
                    HStack(spacing: 4) {
                        Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 10)).foregroundStyle(.orange)
                        Text(SlackDraft.unmatched(name)).foregroundStyle(.secondary)
                        Button { item.to.dropUnresolved(at: index) } label: { Image(systemName: "xmark").font(.system(size: 8, weight: .bold)) }
                            .buttonStyle(.plain)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Remove \(name)")
                    }
                    .padding(.leading, 8)
                    .padding(.trailing, 7)
                    .padding(.vertical, 3)
                    .background(Capsule().strokeBorder(Color.orange.opacity(0.6), lineWidth: 1))
                }
                TextField(item.to.labels.isEmpty ? "Add a person" : "Add", text: $item.recipientQuery)
                    .textFieldStyle(.plain)
                    .frame(width: 110)
                    .padding(.vertical, 3)
                    .accessibilityLabel("Add a recipient")
            }
            if !found.isEmpty, searched == query {
                Text(item.to.unresolved.count > 1 ? "Choose a match for \(query)" : "Choose a recipient")
                    .font(.callout).foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(found.prefix(4)) { person in
                        Button { add(person) } label: {
                            HStack {
                                Image(systemName: "person.crop.circle").foregroundStyle(.secondary)
                                Text(person.choice)
                                Spacer()
                                Image(systemName: "plus.circle").foregroundStyle(.secondary).accessibilityHidden(true)
                            }
                            .contentShape(Rectangle())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 5)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Choose \(person.choice)")
                    }
                }
                .background(RoundedRectangle(cornerRadius: PanelMetrics.innerRadius, style: .continuous).fill(Color.primary.opacity(0.05)))
            }
        }
        .font(.system(size: 13))
        .task(id: query) {
            let q = query
            found = []
            guard q.count >= 2 else { return }
            try? await Task.sleep(nanoseconds: 200_000_000)
            guard !Task.isCancelled, let actions = model.actions else { return }
            let people = await actions.people(q)
            guard !Task.isCancelled, q == query else { return }
            searched = q
            found = people.filter { !item.to.ids.contains($0.id) }
        }
    }

    private func add(_ person: Person) {
        item.to.add(id: person.id, label: person.choice)
        item.recipientQuery = ""
        PanelController.announce("To \(person.choice)")
        found = []
    }
}

/// The message a thread reply answers: who wrote it and where, then its first words, set off by a quiet bar.
struct ThreadQuote: View {
    var thread: SlackThread
    var place: String?

    var body: some View {
        HStack(alignment: .top, spacing: 9) {
            RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                .fill(Color.secondary.opacity(0.35))
                .frame(width: 3)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    Text(thread.from ?? "Original message").font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
                    if let place, place != thread.from {
                        Text("·").foregroundStyle(.tertiary)
                        Text(place).font(.system(size: 12)).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                Text(thread.preview)
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Replying to \(thread.from ?? "a message"): \(thread.preview)")
    }
}

/// A secondary line with an orange warning icon: the word carries the meaning, the color only points at it.
private struct WarningLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 5) {
            configuration.icon.foregroundStyle(.orange)
            configuration.title
        }
    }
}
