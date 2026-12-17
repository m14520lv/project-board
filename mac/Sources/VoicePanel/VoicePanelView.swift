// The voice panel (D-187): the transcript bubble (status word, live words, footer), the action cards under it, and the
// Sent · Undo toast. Every state says its word next to its color, and Reduce Motion leaves only short fades.
import SwiftUI

struct PanelHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

struct VoicePanelView: View {
    @ObservedObject var model: VoiceModel
    @Namespace private var glass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GlassGroup(spacing: 12) {
            VStack(spacing: 10) {
                if model.phase == .onboarding {
                    OnboardingView(model: model)
                        .panelSurface(radius: PanelMetrics.outerRadius, id: "main", in: glass)
                        .transition(.opacity)
                } else if model.phase == .history {
                    HistoryView(model: model)
                        .panelSurface(radius: PanelMetrics.outerRadius, id: "main", in: glass)
                        .transition(.opacity)
                } else {
                    TranscriptBubble(model: model)
                        .panelSurface(radius: PanelMetrics.outerRadius, id: "main", in: glass)
                    if let answer = model.answer {
                        AnswerCardView(answer: answer, model: model)
                            .panelSurface(radius: PanelMetrics.cardRadius, id: "answer", in: glass)
                            .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: -8)).combined(with: .scale(scale: 0.98, anchor: .top)))
                    }
                    ForEach($model.items) { $item in
                        ActionCardView(item: $item, model: model)
                            .panelSurface(radius: PanelMetrics.cardRadius, id: item.id.uuidString, in: glass)
                            .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: -8)).combined(with: .scale(scale: 0.98, anchor: .top)))
                    }
                    ForEach(model.sentToasts) { toast in
                        ToastView(toast: toast, model: model)
                            .panelSurface(radius: PanelMetrics.cardRadius, id: toast.id.uuidString, in: glass)
                            .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: -6)))
                    }
                    if let toast = model.toast {
                        ToastView(toast: toast, model: model)
                            .panelSurface(radius: 22, id: "toast", in: glass)
                            .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: -6)))
                    }
                }
            }
        }
        .frame(width: PanelMetrics.width)
        .padding(PanelMetrics.margin)
        .opacity(model.leaving ? 0 : 1)
        .scaleEffect(model.leaving && !reduceMotion ? 0.975 : 1, anchor: .top)
        .fixedSize(horizontal: false, vertical: true)
        .background(GeometryReader { geo in Color.clear.preference(key: PanelHeightKey.self, value: geo.size.height) })
        .onPreferenceChange(PanelHeightKey.self) { height in model.onHeight?(height) }
        .font(.system(size: 13))
    }
}

// MARK: Transcript

struct TranscriptBubble: View {
    @ObservedObject var model: VoiceModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            StatusRow(model: model)
            LiveWordsView(model: model)
            if model.asking {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small).scaleEffect(0.7).frame(width: 14, height: 14)
                    Text("Looking at your board…")
                }
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
                .transition(.opacity)
            }
            if let notice = model.notice { NoticeRow(notice: notice, model: model) }
            if let error = model.modelError {
                Label(error, systemImage: "exclamationmark.triangle").font(.callout).foregroundStyle(.secondary)
            }
            if model.commandListening {
                Label("Say “send it”, “cancel”, or “change to …”", systemImage: "mic.fill")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .transition(.opacity)
            }
            FooterRow(model: model)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(EdgeGlow(level: model.level, active: model.phase == .listening || model.commandListening))
    }
}

struct StatusRow: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        HStack(spacing: 8) {
            status
            Spacer(minLength: 8)
            if let note = model.engineNote {
                Text(note).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1)
            }
            if model.phase == .listening {
                KeyCap("esc").accessibilityLabel("Press Escape to cancel")
            } else if model.phase != .refining {
                IconButton(icon: "clock.arrow.circlepath", label: "Recent transcripts (⌘Y)") { model.actions?.showHistory() }
                    .disabled(model.protectsUndo)
                CloseButton(model: model)
            }
        }
    }

    @ViewBuilder private var status: some View {
        switch model.phase {
        case .listening:
            if let field = model.dictation {
                Label { Text("Dictating into \(field.label)").lineLimit(1) } icon: { PulsingDot(level: model.level) }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.primary)
            } else {
                Label { Text("Listening") } icon: { PulsingDot(level: model.level) }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.primary)
            }
        case .refining:
            Label("Refining…", systemImage: "sparkles")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.secondary)
        case .review where model.dictation != nil:
            Label("Dictation", systemImage: "character.cursor.ibeam")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.secondary)
        case .review:
            if model.source == .quick {
                Label("Quick transcript", systemImage: "bolt")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .help("The accurate pass wasn’t available, so this is the live engine’s text.")
            } else {
                Label("Transcript", systemImage: "text.quote")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
            }
        default:
            Label("Voice", systemImage: "mic")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.secondary)
        }
    }
}

struct KeyCap: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text)
            .font(.system(size: 10, weight: .medium, design: .rounded))
            .foregroundStyle(.secondary)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(RoundedRectangle(cornerRadius: 5, style: .continuous).strokeBorder(Color.secondary.opacity(0.4), lineWidth: 0.5))
    }
}

struct PulsingDot: View {
    var level: Double
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        Circle()
            .fill(Color.red)
            .frame(width: 8, height: 8)
            .scaleEffect(reduceMotion ? 1 : 0.85 + 0.35 * level)
            .animation(Motion.fade, value: level)
    }
}

/// The live words. Settled words keep their place; new or changed ones fade in and rise 4 pt. Live words are secondary;
/// once settled to the final text they turn primary, and a corrected word cross-fades in its own place.
struct LiveWordsView: View {
    @ObservedObject var model: VoiceModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack(alignment: .topLeading) {
            if model.words.isEmpty {
                Text(model.phase == .listening ? "Start speaking…" : " ")
                    .foregroundStyle(.tertiary)
                    .transition(.opacity)
            }
            words
                .overlay(Shimmer(active: model.phase == .refining && !reduceMotion).mask(words))
        }
        .font(.system(size: 17, weight: .regular))
        .frame(maxWidth: .infinity, minHeight: 24, alignment: .topLeading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(model.words.map(\.text).joined(separator: " "))
    }

    private var words: some View {
        FlowLayout(spacing: 4.5, lineSpacing: 3) {
            ForEach(model.words) { word in
                WordView(word: word)
                    .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: 4)))
            }
        }
    }
}

struct WordView: View {
    var word: LiveWord

    var body: some View {
        ZStack(alignment: .leading) {
            Text(word.text)
                .id(word.text)
                .transition(.opacity)
        }
        .foregroundStyle(word.isFinal ? Color.primary : Color.secondary)
    }
}

struct Shimmer: View {
    var active: Bool
    @State private var phase: CGFloat = -1

    var body: some View {
        GeometryReader { geo in
            LinearGradient(colors: [.clear, Color.white.opacity(0.55), .clear], startPoint: .leading, endPoint: .trailing)
                .frame(width: max(80, geo.size.width * 0.35))
                .offset(x: phase * geo.size.width)
                .blendMode(.plusLighter)
        }
        .opacity(active ? 1 : 0)
        .allowsHitTesting(false)
        .onAppear { animate() }
        .onChange(of: active) { _ in animate() }
    }

    private func animate() {
        guard active else { return }
        phase = -0.4
        withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) { phase = 1.1 }
    }
}

/// A soft glow on the bubble's edge, brighter with the smoothed mic level. Opacity only.
struct EdgeGlow: View {
    var level: Double
    var active: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: PanelMetrics.outerRadius, style: .continuous)
        let colors: [Color] = [Color(red: 0.56, green: 0.78, blue: 0.98), Color(red: 0.72, green: 0.66, blue: 0.98),
                               Color(red: 0.98, green: 0.70, blue: 0.80), Color(red: 0.62, green: 0.90, blue: 0.82),
                               Color(red: 0.56, green: 0.78, blue: 0.98)]
        ZStack {
            shape.strokeBorder(AngularGradient(colors: colors, center: .center), lineWidth: 2.5).blur(radius: 6)
            shape.strokeBorder(AngularGradient(colors: colors, center: .center), lineWidth: 1).opacity(0.8)
        }
        .opacity(active ? (scheme == .dark ? 0.35 : 0.45) + 0.55 * level : 0)
        .animation(reduceMotion ? Motion.fade : .easeOut(duration: 0.15), value: level)
        .animation(Motion.fade, value: active)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

struct NoticeRow: View {
    var notice: Notice
    @ObservedObject var model: VoiceModel

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: notice.isError ? "exclamationmark.triangle.fill" : notice.recovery ? "info.circle" : "text.bubble")
                .foregroundStyle(notice.isError ? Color.orange : Color.secondary)
            Text(notice.text).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            if notice.recovery {
                if model.connection == .disconnected {
                    Button("Connect") { model.actions?.connectBridge() }
                } else if model.connection == .old {
                    Button("Update") { model.actions?.updateBridge() }
                }
                Button("Retry") { model.actions?.retry() }
                    .disabled(model.busy || model.connection == .updating)
            }
            if let copy = notice.copy {
                Button("Copy text") { model.actions?.copy(copy) }.controlSize(.small)
            }
        }
        .font(.system(size: 12))
        .controlSize(.small)
    }
}

struct FooterRow: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "waveform").imageScale(.small)
            Text(model.footer.engine)
            if let quota = model.footer.quota {
                Text("·")
                Text(quota)
            }
            Spacer(minLength: 8)
            accurate
                .disabled(model.downloading)
                .layoutPriority(1)
        }
        .font(.system(size: 11))
        .foregroundStyle(.secondary)
        .lineLimit(1)
    }

    @ViewBuilder private var accurate: some View {
        switch model.footer.accurate {
        case .none:
            EmptyView()
        case .missing:
            Text("Accurate model not installed")
            Button(model.modelError == nil ? "Download (about 3 GB)" : "Retry") { model.actions?.downloadModel() }
                .controlSize(.small)
                .foregroundStyle(.primary)
        case .ready:
            Label("Accurate model ready", systemImage: "checkmark.circle")
        case .unsupported:
            Label("Accurate model needs Apple silicon", systemImage: "info.circle")
        case .failed:
            Label("Model download failed", systemImage: "exclamationmark.triangle")
            Button("Retry") { model.actions?.downloadModel() }.buttonStyle(.link)
        case .preparing(let words):
            Label(words, systemImage: "hourglass")
        case .downloading(let fraction, let words):
            HStack(spacing: 6) {
                ProgressView(value: fraction).progressViewStyle(.linear).frame(width: 70).controlSize(.small)
                    .accessibilityLabel("Accurate model download")
                Text(words).monospacedDigit()
            }
        case .paused(let words):
            Label(words, systemImage: "pause.circle")
            Button("Resume") { model.actions?.downloadModel() }.buttonStyle(.link)
        }
    }
}

struct ToastView: View {
    var toast: Toast
    @ObservedObject var model: VoiceModel

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
            Text(toast.text).foregroundStyle(.primary).lineLimit(1)
            Spacer(minLength: 8)
            if toast.undo != nil {
                Button("Undo") { model.actions?.undo(toast.id) }
                    .accessibilityLabel("Undo: \(toast.text)")
                    .keyboardShortcut("z", modifiers: .command)
                    .font(.system(size: 13, weight: .semibold))
                    .buttonStyle(.plain)
                    .foregroundStyle(Color.accentColor)
            }
        }
        .padding(.horizontal, 18)
        .frame(height: 44)
    }
}
