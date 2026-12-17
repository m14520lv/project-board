// First run (D-187): the microphone, speech recognition, and a shortcut, in the glass panel. Voice works right after
// with the on-device engine: no download, key, or account.
import SwiftUI

struct OnboardingView: View {
    @ObservedObject var model: VoiceModel
    @ObservedObject var settings = VoiceSettings.shared
    @State private var openAtLogin = true

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Label("Voice for Project Board", systemImage: "waveform.circle")
                    .font(.system(size: 15, weight: .semibold))
                Text("Speak a Slack message, a to-do, or a note. Nothing sends until you say so.")
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(spacing: 0) {
                StepRow(icon: "mic", title: "Microphone", detail: "To hear you while the shortcut is down.",
                        state: model.permissions.mic, allow: { model.actions?.requestMic() })
                Divider().padding(.leading, 34)
                StepRow(icon: "waveform", title: "Speech recognition", detail: "Live words, on this Mac.",
                        state: model.permissions.speech, allow: { model.actions?.requestSpeech() })
                Divider().padding(.leading, 34)
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Image(systemName: "keyboard").frame(width: 22).foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Shortcut").font(.system(size: 13, weight: .semibold))
                        HStack(spacing: 10) {
                            ShortcutPicker(settings: settings)
                            Picker("", selection: $settings.mode) {
                                Text("Hold to talk").tag(TalkMode.hold)
                                Text("Tap once").tag(TalkMode.tap)
                            }
                            .pickerStyle(.segmented)
                            .labelsHidden()
                            .fixedSize()
                        }
                        Text(settings.mode == .hold ? "Hold it while you speak. A quick tap listens until you pause."
                            : "Tap it, speak, and it stops after a short pause.")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.vertical, 10)
                if settings.shortcut.needsAccessibility {
                    Divider().padding(.leading, 34)
                    StepRow(icon: "hand.raised", title: "Accessibility",
                            detail: "macOS asks for this before an app can use a single key like Right Option. Until then, use ⌃⌥Space.",
                            state: model.permissions.accessibility ? "allowed" : "ask", allowTitle: "Open Settings",
                            allow: { model.actions?.openAccessibility() })
                }
            }
            Toggle("Open at login, in the menu bar", isOn: $openAtLogin)
                .toggleStyle(.checkbox)
                .foregroundStyle(.secondary)
            HStack {
                if model.permissions.mic != "allowed" {
                    Text("Allow the microphone to finish.").font(.system(size: 11)).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Not now") { model.actions?.close() }
                    .buttonStyle(SecondaryButtonStyle())
                Button("Done") {
                    settings.openAtLoginChoice = openAtLogin
                    model.actions?.finishOnboarding()
                }
                .buttonStyle(PrimaryButtonStyle())
                .keyboardShortcut(.defaultAction)
                .disabled(model.permissions.mic != "allowed")
            }
        }
        .padding(20)
    }
}

struct StepRow: View {
    var icon: String
    var title: String
    var detail: String
    /// "allowed", "denied", or anything else (not asked yet).
    var state: String
    var allowTitle = "Allow"
    var allow: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: icon).frame(width: 22).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 13, weight: .semibold))
                Text(detail).font(.system(size: 11)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            switch state {
            case "allowed":
                Label("Allowed", systemImage: "checkmark.circle.fill").foregroundStyle(.green).font(.system(size: 12, weight: .semibold))
            case "denied":
                Button("Open Settings", action: allow).buttonStyle(SecondaryButtonStyle())
            default:
                Button(allowTitle, action: allow).buttonStyle(SecondaryButtonStyle())
            }
        }
        .padding(.vertical, 10)
    }
}

struct ShortcutPicker: View {
    @ObservedObject var settings: VoiceSettings

    var body: some View {
        Menu {
            ForEach(Shortcut.presets, id: \.title) { preset in
                Button(preset.title) { settings.shortcut = preset }
            }
        } label: {
            Text(settings.shortcut.title)
        }
        .fixedSize()
        .accessibilityLabel("Shortcut: \(settings.shortcut.title)")
    }
}
