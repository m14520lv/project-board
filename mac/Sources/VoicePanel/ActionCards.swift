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
        case .slack: return ("paperplane", "Slack message")
        case .todo: return ("checklist", "To-do")
        case .note: return ("note.text", "Note")
        case .statusDraft: return ("doc.text", "Status draft")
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
        case .slack:
            RecipientsField(item: $item, model: model)
            messageField(placeholder: "Message")
        case .todo:
            messageField(placeholder: "To-do")
        case .note:
            messageField(placeholder: "Note")
        case .statusDraft:
            Text("Draft an update from what’s done since the last one. It opens on the card for you to check.")
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        if case .failed(let reason, _) = item.state {
            Text(reason).font(.system(size: 12)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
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
                    .disabled(item.ids.isEmpty || item.text.trimmingCharacters(in: .whitespaces).isEmpty || item.state == .working)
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
    @State private var query = ""
    @State private var found: [Person] = []
    @State private var search: Task<Void, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            FlowLayout(spacing: 6, lineSpacing: 6) {
                Text("To").foregroundStyle(.secondary).padding(.vertical, 3)
                ForEach(Array(item.labels.enumerated()), id: \.offset) { index, label in
                    HStack(spacing: 4) {
                        Text(label).foregroundStyle(.primary)
                        Button { remove(index) } label: { Image(systemName: "xmark").font(.system(size: 8, weight: .bold)) }
                            .buttonStyle(.plain)
                            .foregroundStyle(.secondary)
                            .accessibilityLabel("Remove \(label)")
                    }
                    .padding(.leading, 9)
                    .padding(.trailing, 7)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(Color.primary.opacity(0.07)))
                }
                TextField(item.labels.isEmpty ? "Add a person" : "Add", text: $query)
                    .textFieldStyle(.plain)
                    .frame(width: 110)
                    .padding(.vertical, 3)
                    .onChange(of: query) { lookUp($0) }
                    .accessibilityLabel("Add a recipient")
            }
            if !found.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(found.prefix(4)) { person in
                        Button { add(person) } label: {
                            HStack {
                                Image(systemName: "person.crop.circle").foregroundStyle(.secondary)
                                Text(person.label)
                                Spacer()
                            }
                            .contentShape(Rectangle())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 5)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .background(RoundedRectangle(cornerRadius: PanelMetrics.innerRadius, style: .continuous).fill(Color.primary.opacity(0.05)))
            }
        }
        .font(.system(size: 13))
    }

    private func remove(_ index: Int) {
        guard item.labels.indices.contains(index) else { return }
        item.labels.remove(at: index)
        if item.ids.indices.contains(index) { item.ids.remove(at: index) }
        if item.kind != "channel" { item.kind = item.ids.count > 1 ? "users" : "user" }
    }

    private func add(_ person: Person) {
        // A person added to a channel message makes it a direct message instead.
        if item.kind == "channel" {
            item.ids = []
            item.labels = []
        }
        if !item.ids.contains(person.id) {
            item.ids.append(person.id)
            item.labels.append(person.label)
        }
        item.kind = item.ids.count > 1 ? "users" : "user"
        query = ""
        found = []
    }

    private func lookUp(_ text: String) {
        search?.cancel()
        let q = text.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { found = []; return }
        search = Task {
            try? await Task.sleep(nanoseconds: 200_000_000)
            guard !Task.isCancelled, let actions = model.actions else { return }
            let people = await actions.people(q)
            if !Task.isCancelled { found = people }
        }
    }
}
