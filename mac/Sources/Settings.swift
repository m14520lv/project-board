// Voice settings (D-187): what's kept on this Mac (UserDefaults, never a key or a transcript) and the Voice Settings
// window. Provider names appear only as the bridge's own labels from /voice/status.
import AppKit
import SwiftUI

enum LiveChoice: String, CaseIterable {
    case apple
    case cloud
}

final class VoiceSettings: ObservableObject {
    static let shared = VoiceSettings(defaults: Config.voiceDefaults)
    private let defaults: UserDefaults

    @Published var shortcut: Shortcut { didSet { save(shortcut, "Voice.shortcut") } }
    @Published var mode: TalkMode { didSet { defaults.set(mode.rawValue, forKey: "Voice.mode") } }
    @Published var live: LiveChoice { didSet { defaults.set(live.rawValue, forKey: "Voice.live") } }
    @Published var accurateFinal: Bool { didSet { defaults.set(accurateFinal, forKey: "Voice.accurate") } }
    @Published var voiceCommands: Bool { didSet { defaults.set(voiceCommands, forKey: "Voice.commands") } }
    @Published var onboarded: Bool { didSet { defaults.set(onboarded, forKey: "Voice.onboarded") } }
    /// Keep the last 20 transcripts on this Mac (§20.9). Turning it off deletes them.
    @Published var keepHistory: Bool { didSet { defaults.set(keepHistory, forKey: "Voice.history") } }
    /// Onboarding's "Open at login" checkbox, applied when it's done.
    var openAtLoginChoice = true

    init(defaults: UserDefaults) {
        self.defaults = defaults
        shortcut = (defaults.data(forKey: "Voice.shortcut")).flatMap { try? JSONDecoder().decode(Shortcut.self, from: $0) } ?? .standard
        mode = TalkMode(rawValue: defaults.string(forKey: "Voice.mode") ?? "") ?? .hold
        live = LiveChoice(rawValue: defaults.string(forKey: "Voice.live") ?? "") ?? .apple
        accurateFinal = defaults.object(forKey: "Voice.accurate") as? Bool ?? true
        voiceCommands = defaults.object(forKey: "Voice.commands") as? Bool ?? true
        onboarded = defaults.bool(forKey: "Voice.onboarded")
        keepHistory = defaults.object(forKey: "Voice.history") as? Bool ?? true
    }

    private func save<T: Encodable>(_ value: T, _ key: String) {
        defaults.set(try? JSONEncoder().encode(value), forKey: key)
    }
}

@MainActor
final class SettingsState: ObservableObject {
    @Published var requests = FeatureRequests()
    @Published var connection: VoiceConnection = .checking
    @Published var status: VoiceStatus?
    @Published var paired = false
    @Published var busy = false
    @Published var message: String?
    @Published var recording = false
    @Published var replacingKey = false
}

enum Format {
    static func gb(_ bytes: Double) -> String { String(format: "%.1f", bytes / 1e9) }

    /// "2026-12-18" as "Fri, Dec 18" (the year too when it isn't this year).
    static func day(_ iso: String) -> String {
        let parse = DateFormatter()
        parse.locale = Locale(identifier: "en_US_POSIX")
        parse.dateFormat = "yyyy-MM-dd"
        guard let date = parse.date(from: String(iso.prefix(10))) else { return iso }
        let out = DateFormatter()
        let thisYear = Calendar.current.component(.year, from: date) == Calendar.current.component(.year, from: Date())
        out.setLocalizedDateFormatFromTemplate(thisYear ? "EEE MMM d" : "EEE MMM d yyyy")
        return out.string(from: date)
    }
    static func number(_ n: Int) -> String {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        return f.string(from: NSNumber(value: n)) ?? "\(n)"
    }
}

struct VoiceSettingsView: View {
    @ObservedObject var settings: VoiceSettings
    @ObservedObject var state: SettingsState
    let controller: VoiceController
    @State private var key = ""
    @State private var limit = ""
    @State private var monitor: Any?
    @State private var openAtLogin = LoginItem.isEnabled

    private var cloudLabel: String { state.status?.labels?.speechify ?? "Cloud live" }
    private var accurateLabel: String { state.status?.labels?.accurate ?? "Accurate" }

    var body: some View {
        Form {
            Section("Mac app bridge") {
                HStack {
                    Label(state.connection.words, systemImage: state.connection == .connected ? "checkmark.circle" : "info.circle")
                        .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    Spacer()
                    switch state.connection {
                    case .disconnected: Button("Connect") { controller.connectBridge() }
                    case .connected: Button("Disconnect") { controller.disconnectBridge() }
                    case .old: Button("Update") { controller.updateBridge() }
                    case .checking, .updating: ProgressView().controlSize(.small)
                    default: Button("Retry") { controller.refreshSettings() }
                    }
                }
                if let message = state.message { Text(message).foregroundStyle(.secondary) }
            }
            Section("Shortcut") {
                LabeledContent("Shortcut") {
                    HStack {
                        ShortcutPicker(settings: settings)
                        Button(state.recording ? "Press keys…" : "Record…") { record() }
                    }
                }
                Picker("Mode", selection: $settings.mode) {
                    Text("Hold to talk").tag(TalkMode.hold)
                    Text("Tap once").tag(TalkMode.tap)
                }
                .pickerStyle(.segmented)
                if settings.shortcut.needsAccessibility && !Accessibility.trusted {
                    HStack(alignment: .firstTextBaseline) {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                        Text("\(settings.shortcut.title) needs Accessibility permission. Until it’s allowed, use \(Shortcut.fallback.title).")
                            .foregroundStyle(.secondary)
                        Spacer()
                        Button("Open Settings") { Accessibility.prompt(); Accessibility.openSettings() }
                    }
                }
            }

            Section("Live words") {
                Picker("Engine", selection: $settings.live) {
                    Text("On this Mac").tag(LiveChoice.apple)
                    Text(cloudLabel).tag(LiveChoice.cloud).disabled(!(state.status?.cloudConnected ?? false))
                }
                Text(settings.live == .apple ? "Words appear as you speak. Audio stays on this Mac."
                    : "Words come from \(cloudLabel) with your own key, and switch to this Mac’s engine if it stops.")
                    .font(.callout).foregroundStyle(.secondary)
            }

            Section("Accurate final pass") {
                Toggle("Re-transcribe on this Mac when you stop", isOn: $settings.accurateFinal)
                modelRow
            }

            Section("Feature requests") {
                Text("Only categories and counts stay on this Mac. Nothing is submitted. Copy the list to share it yourself.")
                    .font(.callout).foregroundStyle(.secondary)
                if state.requests.labels.isEmpty {
                    Text("No requests yet.").foregroundStyle(.secondary)
                } else {
                    ForEach(state.requests.labels, id: \.self) { label in
                        LabeledContent(label, value: String(state.requests.counts[label] ?? 0))
                    }
                    HStack {
                        Button("Copy list") { controller.copy(state.requests.export) }
                        Spacer()
                        Button("Clear requests") { controller.clearRequests() }
                    }
                }
            }

            Section(cloudLabel) { cloudRows }

            Section("History") {
                Toggle("Keep my last 20 transcripts on this Mac", isOn: $settings.keepHistory)
                Text("Kept only on this Mac, in a file only you can read. Never synced, backed up, or sent anywhere. Turning this off deletes them.")
                    .font(.callout).foregroundStyle(.secondary)
                if settings.keepHistory { SettingsHistory(model: controller.model) }
            }

            Section("More") {
                Toggle("Listen for “send it” or “cancel” after actions show", isOn: $settings.voiceCommands)
                Toggle("Open at login, in the menu bar", isOn: $openAtLogin)
                    .onChange(of: openAtLogin) { on in
                        try? LoginItem.set(on)
                        if LoginItem.needsApproval { LoginItem.openSettings() }
                    }
            }
        }
        .formStyle(.grouped)
        .frame(width: 520)
        .disabled(state.busy)
        .onDisappear { stopRecording() }
    }

    @ViewBuilder private var modelRow: some View {
        let accurate = state.status?.accurate
        switch accurate?.state ?? "unknown" {
        case "ready":
            LabeledContent(accurateLabel) {
                HStack {
                    let shared = accurate?.source == "shared"
                    Label(VoiceWords.ready(source: accurate?.source, sharedName: state.status?.labels?.sharedSource),
                          systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                    if !shared { Button("Remove") { controller.model(.remove) } }
                }
            }
        case "downloading", "paused":
            let p = accurate?.progress
            VStack(alignment: .leading) {
                if accurate?.setupLabel == nil {
                    ProgressView(value: p.map { $0.total > 0 ? min(1, max(0, $0.bytes / $0.total)) : 0 } ?? 0)
                        .accessibilityLabel("Accurate model download")
                }
                HStack {
                    Text(accurate?.setupLabel ?? (accurate?.state == "paused" ? "Paused" : "Downloading…"))
                    if accurate?.setupLabel == nil, let p { Text("\(Format.gb(p.bytes)) of \(Format.gb(p.total)) GB").monospacedDigit() }
                    Spacer()
                    Button(accurate?.state == "paused" ? "Resume" : "Pause") { controller.model(accurate?.state == "paused" ? .download : .pause) }
                    Button("Cancel") { controller.model(.remove) }
                }
                .foregroundStyle(.secondary)
            }
        case "not_installed":
            LabeledContent("\(accurateLabel) · Not installed") {
                Button("Download (about 3 GB)") { controller.model(.download) }
            }
            Text("Runs on your Mac. Audio never leaves it.").font(.callout).foregroundStyle(.secondary)
        case "unsupported":
            Label("Needs an Apple Silicon Mac. The live engine’s text is used.", systemImage: "info.circle").foregroundStyle(.secondary)
        case "error":
            HStack {
                Label(VoiceWords.model(accurate?.error), systemImage: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                Spacer()
                Button("Try again") { controller.model(.download) }
            }
        default:
            Text("Model status unavailable until voice connects.").foregroundStyle(.secondary)
        }
    }

    @ViewBuilder private var cloudRows: some View {
        let cloud = state.status?.cloud
        if cloud?.pending == true && !state.replacingKey {
            Text("Checking your key…").foregroundStyle(.secondary)
        } else if cloud?.connected == true && !state.replacingKey {
            LabeledContent("Key") {
                HStack {
                    Label("Connected · your key\(cloud?.last4.map { " ••••\($0)" } ?? "")", systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                    Button("Replace") { state.replacingKey = true }
                    Button("Remove") { controller.removeCloudKey() }
                }
            }
            if let left = state.status?.wordsLeft, let limit = cloud?.wordLimit {
                Text("\(Format.number(left)) of \(Format.number(limit)) words left this month").foregroundStyle(.secondary)
            }
            if let error = cloud?.error {
                Label(VoiceWords.cloudKey(error), systemImage: "exclamationmark.triangle.fill").foregroundStyle(.orange)
            }
            LabeledContent("Monthly words") {
                HStack {
                    TextField("", text: $limit, prompt: Text(cloud?.wordLimit.map(Format.number) ?? "500,000")).frame(width: 110)
                    Button("Save") {
                        if let words = Int(limit.filter(\.isNumber)) { controller.setCloudLimit(words) }
                        limit = ""
                    }
                    .disabled(Int(limit.filter(\.isNumber)) == nil)
                }
            }
        } else {
            Text("Optional. Live words from a cloud engine, with a key you create on its site. The bridge’s setup page walks you through it.")
                .font(.callout).foregroundStyle(.secondary)
            LabeledContent("Your key") {
                HStack {
                    SecureField("Paste your key", text: $key).frame(width: 220)
                    Button(state.replacingKey ? "Replace key" : "Add key") {
                        let entered = key
                        key = ""
                        state.replacingKey = false
                        controller.setCloudKey(entered)
                    }
                    .disabled(key.trimmingCharacters(in: .whitespaces).isEmpty || !state.paired)
                }
            }
            Button("Open the bridge’s setup page") { controller.openBridgeSetup() }
                .buttonStyle(.link)
        }
    }

    private func record() {
        if state.recording { return stopRecording() }
        state.recording = true
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            if event.keyCode == 53 {
                stopRecording()
                return nil
            }
            if let shortcut = Shortcut.from(event: event) {
                settings.shortcut = shortcut
                stopRecording()
                return nil
            }
            return event
        }
    }

    private func stopRecording() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        state.recording = false
    }
}

/// The recent transcripts in Voice Settings: the same rows as the panel's, with Copy, Use again, and Delete.
struct SettingsHistory: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        if model.history.isEmpty {
            Text("Nothing yet.").foregroundStyle(.secondary)
        } else {
            ForEach(model.history) { entry in HistoryRow(entry: entry, actions: model.actions) }
            HStack {
                Button("Show in the panel (⌘Y)") { model.actions?.showHistory() }
                Spacer()
                Button("Clear all") { model.actions?.clearHistory() }
            }
        }
    }
}
