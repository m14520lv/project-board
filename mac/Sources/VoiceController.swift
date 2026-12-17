// Voice, end to end (D-187): the shortcut drives the state machine; a recording runs the mic into the live engine
// (words on screen) and keeps the clip in memory; stopping runs the accurate pass, settles the words, and asks the bridge
// for actions, which show as cards. Nothing is sent until Send (or "send it"). Nothing runs at rest: the mic, the
// engines, and the 100 ms ticker exist only while recording.
import AppKit
import AVFoundation
import Combine
import SwiftUI

/// The board in the app's web view (the page's `window.__pbVoice`).
protocol BoardAccess: AnyObject {
    func boardCards() async -> [BoardCard]
    func boardApply(_ action: [String: Any]) async -> (ok: Bool, cardTitle: String?)
    func showBoard()
    /// A compact board for one question, built when asked and never kept (§20.6).
    func boardSnapshot() async -> [String: Any]?
    func boardJump(_ ref: [String: Any]) async -> Bool
    /// The board text field with focus, only while the board window is the one you're typing in (§20.7).
    func focusedField() async -> DictationField?
    func insertText(_ text: String) async -> Bool
}

/// Audio-queue state: the silence detector lives with the samples.
private final class AudioState {
    var detector = SilenceDetector()
}

@MainActor
final class VoiceController: PanelActions {
    let model = VoiceModel()
    lazy var panel = PanelController(model: model)
    let settings = VoiceSettings.shared
    let bridge: VoiceBridge
    weak var board: BoardAccess?
    var statusMenu: StatusMenu?
    var log: (String) -> Void = { _ in }

    private let hotkeys = HotKeyCenter()
    private let audioQueue = DispatchQueue(label: "voice.audio", qos: .userInitiated)
    private lazy var capture = AudioCapture(queue: audioQueue)
    private var machine: HotKeyMachine
    private var session: LiveSession?
    private var audioState = AudioState()
    private var ticker: Timer?
    private(set) var status: VoiceStatus?
    var cards: [BoardCard] = []
    private var cardsTask: Task<[BoardCard], Never>?
    private var commandMode = false
    private var toastTask: Task<Void, Never>?
    private var hideTask: Task<Void, Never>?
    private var pollTask: Task<Void, Never>?
    private var permissionTimer: Timer?
    private var subscriptions: Set<AnyCancellable> = []
    private var engineName = "apple"
    private var settingsWindow: NSWindow?
    private let settingsState = SettingsState()
    private let allowWindow = AllowWindow()
    private var pairTask: Task<Void, Never>?
    var fieldTask: Task<DictationField?, Never>?
    private let historyStore: HistoryStore
    private var history = TranscriptHistory()

    init(bridge: VoiceBridge) {
        self.bridge = bridge
        machine = HotKeyMachine(mode: VoiceSettings.shared.mode)
        // A scripted run keeps its history in a throwaway folder, never the person's own.
        historyStore = Config.voiceScripted
            ? HistoryStore(folder: FileManager.default.temporaryDirectory.appendingPathComponent("pb-voice-test-\(UUID().uuidString)/Voice"))
            : .standard(bundleID: Bundle.main.bundleIdentifier ?? "project-board")
        model.actions = self
        if settings.keepHistory { history = historyStore.load() }
        model.history = history.entries
        model.historyOn = settings.keepHistory
        settings.$keepHistory.dropFirst().sink { [weak self] on in
            guard let self else { return }
            if !on { self.clearHistory() }
            self.model.historyOn = on
        }.store(in: &subscriptions)
    }

    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    // MARK: Shortcut

    func installShortcut() {
        hotkeys.onDown = { [weak self] in self?.key(.down(self?.now ?? 0)) }
        hotkeys.onUp = { [weak self] in self?.key(.up(self?.now ?? 0)) }
        hotkeys.onOtherKey = { [weak self] in self?.key(.otherKey(self?.now ?? 0)) }
        hotkeys.onEscape = { [weak self] in self?.escape() }
        hotkeys.onHistory = { [weak self] in self?.toggleHistory() }
        hotkeys.install(settings.shortcut)
        settings.$shortcut.dropFirst().sink { [weak self] s in self?.hotkeys.install(s) }.store(in: &subscriptions)
        settings.$mode.dropFirst().sink { [weak self] m in
            guard let self, !self.machine.isRecording else { return }
            self.machine = HotKeyMachine(mode: m)
        }.store(in: &subscriptions)
    }

    var shortcutTitle: String {
        hotkeys.usingFallback ? "\(Shortcut.fallback.title) (\(settings.shortcut.title) needs Accessibility)" : settings.shortcut.title
    }

    private func key(_ event: HotKeyEvent) {
        // While cards wait, the shortcut listens for a spoken reply instead of a new recording.
        if case .down = event, !machine.isRecording, model.phase == .review, !model.pendingItems.isEmpty {
            machine = HotKeyMachine(mode: .tap)
            if machine.handle(event) == .start { begin(command: true) }
            return
        }
        guard let action = machine.handle(event) else { return }
        perform(action)
    }

    private func perform(_ action: HotKeyAction) {
        log("voice: \(action)")
        switch action {
        case .start: begin(command: false)
        case .stop: end()
        case .cancel(let reason): cancelRecording(reason)
        }
    }

    /// The menu's Start Voice and the board's mic button: listen until a pause.
    func startFromButton() {
        guard !machine.isRecording else { return }
        machine = HotKeyMachine(mode: settings.mode)
        if machine.startLatched(at: now) == .start { begin(command: false) }
    }

    private func escape() {
        if machine.isRecording {
            if let action = machine.handle(.escape) { perform(action) }
        } else {
            close()
        }
    }

    // MARK: Recording

    private func begin(command: Bool) {
        hideTask?.cancel()
        if !command && (!settings.onboarded || AudioCapture.permission != .authorized) && !Config.voiceScripted {
            machine = HotKeyMachine(mode: settings.mode)
            return showOnboarding()
        }
        commandMode = command
        if command {
            model.commandListening = true
        } else {
            toastTask?.cancel()
            model.toast = nil
            model.reset()
            model.phase = .listening
            cardsTask = Task { [weak self] in await self?.board?.boardCards() ?? [] }
            watchForField()
        }
        panel.show()
        hotkeys.setPanelKeys(true)
        statusMenu?.setRecording(true)
        if !command { PanelController.announce("Listening") }
        Task { await refreshStatus() }

        let useCloud = !command && settings.live == .cloud && (status?.cloudUsable ?? false)
        let primary: LiveEngine = useCloud ? (bridge.liveRequest().map { BridgeLiveEngine(request: $0) } ?? AppleSpeech.make()) : AppleSpeech.make()
        engineName = primary.name
        updateFooter()
        let context = cards.map(\.title)
        let session = LiveSession(
            primary: primary, fallback: { primary.name == "apple" ? nil : AppleSpeech.make() }, context: context, queue: audioQueue,
            onHypothesis: { [weak self] h in Task { @MainActor in self?.hypothesis(h) } },
            onSwitch: { [weak self] name, reason in
                Task { @MainActor in
                    guard let self else { return }
                    self.engineName = name
                    self.model.engineNote = VoiceWords.liveFallback(reason, label: self.status?.labels?.speechify ?? "Cloud live")
                    self.updateFooter()
                }
            })
        self.session = session
        let state = AudioState()
        audioState = state
        audioQueue.async { session.start() }
        do {
            try capture.start { [weak self] samples, db in
                session.feed(samples)
                let speaking = state.detector.feed(decibels: db)
                let level = state.detector.level
                Task { @MainActor in
                    guard let self else { return }
                    self.model.level = level
                    if speaking { self.key(.speech(self.now)) }
                }
            }
        } catch {
            session.cancel()
            self.session = nil
            machine = HotKeyMachine(mode: settings.mode)
            return showNotice("Can’t use the microphone. Check Privacy & Security → Microphone.", isError: true)
        }
        ticker?.invalidate()
        ticker = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                self.key(.tick(self.now))
            }
        }
    }

    /// A board text field with focus when the shortcut went down: the words are typed there instead of becoming
    /// actions, and the cloud engine hears which field it is.
    func watchForField() {
        fieldTask = Task { [weak self] in await self?.board?.focusedField() }
        Task { [weak self] in
            guard let field = await self?.fieldTask?.value, let self, self.model.phase == .listening else { return }
            self.model.dictation = field
            if let session = self.session { self.audioQueue.async { session.setField(field.context) } }
            PanelController.announce("Dictating into \(field.label)")
            self.log("voice: dictating \(field.kind)")
        }
    }

    private func stopAudio() {
        capture.stop()
        ticker?.invalidate()
        ticker = nil
        statusMenu?.setRecording(false)
        model.level = 0
    }

    private func hypothesis(_ h: Hypothesis) {
        guard model.phase == .listening, !commandMode else { return }
        withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) {
            model.transcript.update(h.text)
            model.words = model.transcript.words
        }
    }

    private func end() {
        stopAudio()
        guard let session else { return }
        self.session = nil
        machine = HotKeyMachine(mode: settings.mode)
        if commandMode {
            Task {
                let text = await session.stop(timeout: 2)
                self.command(text)
            }
            return
        }
        model.phase = .refining
        PanelController.announce("Refining")
        Task {
            let cards = await cardsTask?.value ?? []
            self.cards = cards
            if self.model.dictation == nil, let field = await self.fieldTask?.value { self.model.dictation = field }
            let accurate: FinalEngine? = settings.accurateFinal && bridge.isPaired && (status?.accurate.map { $0.state == "ready" } ?? true)
                ? BridgeAccurateEngine(bridge: bridge) : nil
            let final = await session.finishTranscript(accurate: accurate, terms: cards.map(\.title))
            self.settle(final)
        }
    }

    private func cancelRecording(_ reason: CancelReason) {
        stopAudio()
        session?.cancel()
        session = nil
        machine = HotKeyMachine(mode: settings.mode)
        if commandMode {
            commandMode = false
            model.commandListening = false
            return
        }
        if reason == .nothingHeard {
            showNotice("Didn’t hear anything.", isError: false)
            scheduleHide(after: 1.6)
        } else {
            close()
        }
    }

    // MARK: Final text and actions

    func settle(_ final: FinalTranscript) {
        guard model.phase == .refining else { return }
        withAnimation(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? Motion.fade : .easeInOut(duration: 0.35)) {
            model.transcript.settle(final: final.text)
            model.words = model.transcript.words
            model.source = final.source
            model.phase = .review
        }
        if final.source == .quick, status?.accurate?.state == "not_installed", !settings.nudgeDismissed {
            settings.nudgeDismissed = true
            model.footer.accurate = .nudge
        }
        guard !final.text.isEmpty else {
            showNotice("Didn’t catch that. Try again.", isError: false)
            return scheduleHide(after: 1.6)
        }
        remember(final.text)
        if let field = model.dictation {
            Task { await self.type(final.text, into: field) }
            return
        }
        PanelController.announce(final.text)
        Task { await self.route(final.text) }
    }

    /// A clear question goes to ask; anything else to intent, which can still mark it a question.
    private func route(_ text: String) async {
        if Question.isQuestion(text) { await ask(text) } else { await intent(text) }
    }

    private func type(_ text: String, into field: DictationField) async {
        if await board?.insertText(text) == true {
            log("voice: typed")
            PanelController.announce("Typed into \(field.label)")
            withAnimation(Motion.fade) { showToast(Toast(text: "Typed into \(field.label)", undo: nil, until: Date().addingTimeInterval(1.4))) }
        } else {
            showNotice("Couldn’t type into \(field.label). Click into it and try again, or copy the text.", isError: true, copy: text)
        }
    }

    private func ask(_ text: String) async {
        guard bridge.isPaired else {
            return showNotice("Connect the bridge in Voice Settings to ask about your board.", isError: false, copy: text)
        }
        withAnimation(Motion.fade) { model.asking = true }
        PanelController.announce("Looking at your board")
        log("voice: asking")
        guard let snapshot = await board?.boardSnapshot() else {
            model.asking = false
            return showNotice("Couldn’t read the board. Open it and try again.", isError: true, copy: text)
        }
        do {
            let answer = try await bridge.ask(question: text, board: snapshot)
            withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) {
                model.asking = false
                model.answer = answer
            }
            PanelController.announce(answer.answer)
            log("voice: answer \(answer.refs.count)")
        } catch let error as BridgeError {
            model.asking = false
            let words = error == .http(404, "not_found") ? "Asking about your board needs a newer bridge. Update it from Project Board’s Settings." : error.words
            showNotice(words, isError: true, copy: text)
        } catch {
            model.asking = false
            showNotice("Couldn’t get an answer from that.", isError: true, copy: text)
        }
    }

    private func intent(_ text: String) async {
        guard bridge.isPaired else {
            return showNotice("Connect the bridge in Voice Settings to turn this into actions.", isError: false, copy: text)
        }
        do {
            let all = try await bridge.intent(transcript: text, cards: cards)
            let actions = all.filter { $0 != .question }
            guard actions.count < all.count else { return show(actions: actions, transcript: text) }
            if !actions.isEmpty { show(actions: actions, transcript: text) }
            await ask(text)
        } catch let error as BridgeError {
            showNotice(error.words, isError: true, copy: text)
        } catch {
            showNotice("Couldn’t read actions from that.", isError: true, copy: text)
        }
    }

    func show(actions: [VoiceAction], transcript: String) {
        guard !actions.isEmpty else {
            return showNotice("No actions in that.", isError: false, copy: transcript)
        }
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        for (i, action) in actions.enumerated() {
            let item = ActionItem(action, cards: cards)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.04 * Double(i)) {
                withAnimation(Motion.pick(reduce)) { self.model.items.append(item) }
            }
        }
        let words = actions.count == 1 ? "1 action ready" : "\(actions.count) actions ready"
        PanelController.announce(words)
        log("voice: review \(actions.count)")
        for item in actions.map({ ActionItem($0, cards: cards) }) {
            if item.thread != nil {
                log("voice: card slack thread in \(item.to.labels.joined(separator: ", "))")
            } else if item.isSlack {
                let blocked = item.to.blocker(text: item.text).map { " blocked: \($0)" } ?? ""
                let missing = item.replyNotFound == nil ? "" : " reply not found"
                log("voice: card slack to \(item.to.labels.joined(separator: ", "))\(blocked)\(missing)")
            } else {
                log("voice: card \(item.action.json["type"] as? String ?? "") on \(item.cardTitle ?? "Inbox")")
            }
        }
        if settings.voiceCommands, actions.contains(where: { if case .slack = $0 { return true } else { return false } }),
           AudioCapture.permission == .authorized, !Config.voiceScripted
        {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.listenForCommand() }
        }
    }

    private func listenForCommand() {
        guard model.phase == .review, !model.pendingItems.isEmpty, !machine.isRecording else { return }
        machine = HotKeyMachine(mode: .tap)
        machine.silenceStop = 1.2
        machine.nothingHeard = 6
        if machine.startLatched(at: now) == .start { begin(command: true) }
    }

    private func command(_ text: String) {
        commandMode = false
        model.commandListening = false
        guard let command = SpokenCommand.parse(text) else { return }
        log("voice: command \(command)")
        apply(command)
    }

    func apply(_ command: SpokenCommand) {
        let slack = model.items.filter { $0.isSlack && $0.state == .pending }
        switch command {
        case .send:
            slack.forEach { send($0.id) }
        case .cancel:
            model.pendingItems.forEach { discard($0.id) }
        case .change(let text):
            guard let target = slack.first ?? model.pendingItems.first, let i = model.index(target.id) else { return }
            model.items[i].text = text
            PanelController.announce("Changed. Say send it, or press Send.")
            if settings.voiceCommands { DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.listenForCommand() } }
        case .recipient(let name):
            guard let target = slack.first else { return }
            Task { @MainActor in
                let match = (try? await bridge.people(name))?.first
                guard let match, let i = model.index(target.id), model.items[i].state == .pending else {
                    PanelController.announce("Couldn’t find \(name).")
                    showNotice("Couldn’t find \(name) in Slack.", isError: false)
                    return
                }
                model.items[i].to.replace(id: match.id, label: match.label)
                PanelController.announce("Now to \(match.label). Say send it, or press Send.")
                if settings.voiceCommands { DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.listenForCommand() } }
            }
        }
    }

    /// Settings → Voice on the board (§20.3) posts its two choices; they're this Mac's too.
    func applyBoardPrefs(_ prefs: [String: Any]) {
        if let live = (prefs["live"] as? String).flatMap(LiveChoice.init(rawValue:)) { settings.live = live }
        if let accurate = prefs["accurate"] as? Bool { settings.accurateFinal = accurate }
    }

    // MARK: Panel actions

    func send(_ id: UUID) {
        guard let i = model.index(id), case .slack = model.items[i].action, model.items[i].state == .pending || isFailed(i) else { return }
        let item = model.items[i]
        guard case .slack(let to, let text, let thread, _) = item.edited else { return }
        if let blocker = item.to.blocker(text: text) {
            // "Send it" while a name is unmatched: say why instead of sending to fewer people than were asked for.
            withAnimation(Motion.fade) { model.items[i].askedToSend = true }
            PanelController.announce(blocker)
            log("voice: send blocked")
            return
        }
        model.items[i].state = .working
        Task {
            do {
                let result = try await bridge.send(to: to, text: text, clientId: item.id.uuidString, threadTs: thread?.ts)
                guard let j = model.index(id) else { return }
                if result.ok, let channel = result.channel, let ts = result.ts {
                    let until = max(result.undoUntil ?? Date().addingTimeInterval(8), Date().addingTimeInterval(2))
                    model.items[j].state = .sent(channel: channel, ts: ts, until: until)
                    PanelController.announce("Sent")
                    log(thread == nil ? "voice: sent" : "voice: sent thread")
                    try? await Task.sleep(nanoseconds: 900_000_000)
                    let names = to.labels.joined(separator: ", ")
                    let words = thread.map { "Replied to \($0.from ?? names)" } ?? (names.isEmpty ? "Sent" : "Sent to \(names)")
                    withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) {
                        model.items.removeAll { $0.id == id }
                        showToast(Toast(text: words, undo: (channel, ts), until: until))
                    }
                } else {
                    model.items[j].state = .failed(VoiceWords.sendFailure(result.reason), link: result.fallback?.deepLink)
                    PanelController.announce("Not sent")
                }
            } catch let error as BridgeError {
                if let j = model.index(id) { model.items[j].state = .failed(error.words, link: nil) }
                PanelController.announce("Not sent")
            } catch {
                if let j = model.index(id) { model.items[j].state = .failed("Couldn’t reach the bridge.", link: nil) }
            }
        }
    }

    private func isFailed(_ i: Int) -> Bool {
        if case .failed = model.items[i].state { return true }
        return false
    }

    func apply(_ id: UUID) {
        guard let i = model.index(id), model.items[i].state == .pending || isFailed(i) else { return }
        let item = model.items[i]
        model.items[i].state = .working
        Task {
            let result = await board?.boardApply(item.edited.json) ?? (ok: false, cardTitle: nil)
            guard let j = model.index(id) else { return }
            if result.ok {
                let where_ = result.cardTitle ?? item.cardTitle ?? "Inbox"
                let words: String
                switch item.action {
                case .statusDraft: words = "Draft ready on \(where_)"
                case .note: words = "Noted on \(where_)"
                default: words = "Added to \(where_)"
                }
                model.items[j].state = .done(words)
                PanelController.announce(words)
                if case .statusDraft = item.action { board?.showBoard() }
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) { model.items.removeAll { $0.id == id } }
                checkDone()
            } else {
                model.items[j].state = .failed("The board didn’t take it. Open the board and try again.", link: nil)
                PanelController.announce("Not added")
            }
        }
    }

    func discard(_ id: UUID) {
        withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) { model.items.removeAll { $0.id == id } }
        checkDone()
    }

    func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        PanelController.announce("Copied")
    }

    func openSlack(_ id: UUID) {
        guard let i = model.index(id) else { return }
        copy(model.items[i].text)
        var link: String?
        if case .failed(_, let l) = model.items[i].state { link = l }
        if let url = URL(string: link ?? "slack://open"), ["slack", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
    }

    private func showToast(_ toast: Toast) {
        model.toast = toast
        toastTask?.cancel()
        toastTask = Task {
            let wait = max(1, toast.until.timeIntervalSinceNow)
            try? await Task.sleep(nanoseconds: UInt64(wait * 1e9))
            guard !Task.isCancelled else { return }
            withAnimation(Motion.fade) { model.toast = nil }
            checkDone()
        }
    }

    func undo() {
        guard let undo = model.toast?.undo else { return }
        toastTask?.cancel()
        Task {
            do {
                try await bridge.unsend(channel: undo.channel, ts: undo.ts)
                showToast(Toast(text: "Message deleted", undo: nil, until: Date().addingTimeInterval(2.5)))
                PanelController.announce("Message deleted")
            } catch {
                showToast(Toast(text: "Couldn’t undo. It may already be too late.", undo: nil, until: Date().addingTimeInterval(3)))
            }
        }
    }

    private func checkDone() {
        guard model.phase == .review || model.phase == .notice else { return }
        // An answer, or one still coming, stays until it's closed.
        if model.answer != nil || model.asking { return }
        if model.items.contains(where: { $0.state == .pending || $0.state == .working }) || model.toast != nil { return }
        if model.items.contains(where: { if case .failed = $0.state { return true } else { return false } }) { return }
        scheduleHide(after: 1.0)
    }

    private func scheduleHide(after seconds: TimeInterval) {
        hideTask?.cancel()
        hideTask = Task {
            try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
            guard !Task.isCancelled, !machine.isRecording else { return }
            close()
        }
    }

    func close() {
        if machine.isRecording || session != nil {
            stopAudio()
            session?.cancel()
            session = nil
            machine = HotKeyMachine(mode: settings.mode)
        }
        commandMode = false
        fieldTask?.cancel()
        fieldTask = nil
        permissionTimer?.invalidate()
        permissionTimer = nil
        pollTask?.cancel()
        toastTask?.cancel()
        hideTask?.cancel()
        model.toast = nil
        model.phase = .hidden
        model.reset()
        hotkeys.setPanelKeys(false)
        panel.hide()
        log("voice: closed")
    }

    private func showNotice(_ text: String, isError: Bool, copy: String? = nil) {
        if model.phase == .hidden || model.phase == .onboarding || model.phase == .listening || model.phase == .refining {
            model.phase = model.words.isEmpty ? .notice : .review
        }
        withAnimation(Motion.fade) { model.notice = Notice(text: text, isError: isError, copy: copy) }
        panel.show()
        hotkeys.setPanelKeys(true)
        PanelController.announce(text)
        log("voice: notice \(text)")
    }

    // MARK: Answers and history

    func jump(_ ref: AskRef) {
        Task {
            if await board?.boardJump(ref.json) == true {
                log("voice: jump \(ref.cardId)")
                board?.showBoard()
            } else {
                showNotice("That isn’t on the board anymore.", isError: false)
            }
        }
    }

    private func remember(_ text: String) {
        guard settings.keepHistory else { return }
        history.add(text)
        historyStore.save(history)
        model.history = history.entries
    }

    private func toggleHistory() {
        if model.phase == .history { close() } else { showHistory() }
    }

    func showHistory() {
        guard !machine.isRecording, model.phase != .onboarding else { return }
        hideTask?.cancel()
        toastTask?.cancel()
        model.toast = nil
        model.reset()
        model.history = history.entries
        model.historyOn = settings.keepHistory
        model.phase = .history
        panel.show()
        hotkeys.setPanelKeys(true)
        PanelController.announce("Recent transcripts")
        log("voice: history \(history.entries.count)")
    }

    /// Runs an earlier transcript again, as if it had just been said: actions, an answer, never a dictation.
    func reuse(_ id: UUID) {
        guard let entry = history.entries.first(where: { $0.id == id }) else { return }
        model.reset()
        model.transcript.settle(final: entry.text)
        model.words = model.transcript.words
        model.source = .accurate
        model.phase = .review
        model.toast = nil
        hideTask?.cancel()
        panel.show()
        hotkeys.setPanelKeys(true)
        log("voice: reuse")
        Task {
            if cards.isEmpty { cards = await board?.boardCards() ?? [] }
            await route(entry.text)
        }
    }

    func deleteHistory(_ id: UUID) {
        history.remove(id)
        historyStore.save(history)
        withAnimation(Motion.pick(NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)) { model.history = history.entries }
        log("voice: history deleted")
    }

    func clearHistory() {
        history.clear()
        historyStore.delete()
        withAnimation(Motion.fade) { model.history = [] }
        log("voice: history cleared")
    }

    /// Where the file is, for scripted runs to check it stays private. Never the contents.
    var historyFile: URL { historyStore.file }

    // MARK: Status and footer

    func refreshStatus() async {
        guard bridge.isPaired else {
            status = nil
            return updateFooter()
        }
        status = try? await bridge.status()
        updateFooter()
    }

    func updateFooter() {
        var footer = model.footer
        if engineName == "apple" {
            footer.engine = "On this Mac"
            footer.quota = nil
        } else {
            footer.engine = status?.labels?.speechify ?? "Cloud live"
            footer.quota = status?.wordsLeft.map { "\(Format.number($0)) words left" }
        }
        switch status?.accurate?.state {
        case "downloading":
            let p = status?.accurate?.progress
            let fraction = p.map { $0.total > 0 ? $0.bytes / $0.total : 0 } ?? 0
            footer.accurate = .downloading(fraction: fraction, words: p.map { "Downloading… \(Format.gb($0.bytes)) of \(Format.gb($0.total)) GB" } ?? "Downloading…")
            pollWhileDownloading()
        case "paused":
            footer.accurate = .paused(words: "Download paused")
        default:
            if footer.accurate != .nudge { footer.accurate = .none }
            if status?.accurate?.state != "not_installed" && footer.accurate == .nudge { footer.accurate = .none }
        }
        model.footer = footer
    }

    private func pollWhileDownloading() {
        guard pollTask == nil else { return }
        pollTask = Task {
            while !Task.isCancelled, panel.isVisible || settingsWindow?.isVisible == true {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                await refreshStatus()
                settingsState.status = status
                if status?.accurate?.state != "downloading" { break }
            }
            pollTask = nil
        }
    }

    func downloadModel() {
        Task {
            do { try await bridge.model(.download) } catch let error as BridgeError { showNotice(error.words, isError: true) } catch {}
            await refreshStatus()
        }
    }

    func dismissNudge() {
        settings.nudgeDismissed = true
        model.footer.accurate = .none
    }

    func people(_ query: String) async -> [Person] {
        (try? await bridge.people(query)) ?? []
    }

    // MARK: Onboarding

    func showOnboarding() {
        refreshPermissions()
        model.reset()
        model.phase = .onboarding
        panel.show()
        panel.makeKey()
        hotkeys.setPanelKeys(true)
        permissionTimer?.invalidate()
        permissionTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refreshPermissions() }
        }
    }

    private func refreshPermissions() {
        func word(_ s: AVAuthorizationStatus) -> String { s == .authorized ? "allowed" : s == .notDetermined ? "ask" : "denied" }
        let speech = AppleSpeech.permission
        let next = VoiceModel.Permissions(mic: word(AudioCapture.permission),
                                          speech: speech == .authorized ? "allowed" : speech == .notDetermined ? "ask" : "denied",
                                          accessibility: Accessibility.trusted)
        if next != model.permissions { model.permissions = next }
    }

    func finishOnboarding() {
        settings.onboarded = true
        try? LoginItem.set(settings.openAtLoginChoice)
        hotkeys.install(settings.shortcut)
        close()
    }

    func requestMic() {
        if AudioCapture.permission == .denied || AudioCapture.permission == .restricted {
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")!)
            return
        }
        Task {
            _ = await AudioCapture.requestPermission()
            refreshPermissions()
        }
    }

    func requestSpeech() {
        if AppleSpeech.permission == .denied || AppleSpeech.permission == .restricted {
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition")!)
            return
        }
        Task {
            _ = await AppleSpeech.requestPermission()
            refreshPermissions()
        }
    }

    func openAccessibility() {
        Accessibility.prompt()
        Accessibility.openSettings()
    }

    // MARK: Settings window

    func openSettings() {
        if settingsWindow == nil {
            let host = NSHostingView(rootView: VoiceSettingsView(settings: settings, state: settingsState, controller: self))
            let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 640), styleMask: [.titled, .closable],
                               backing: .buffered, defer: false)
            win.title = "Voice Settings"
            win.isReleasedWhenClosed = false
            win.contentView = host
            win.center()
            settingsWindow = win
        }
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.makeKeyAndOrderFront(nil)
        refreshSettings()
    }

    func refreshSettings() {
        Task {
            settingsState.paired = bridge.isPaired
            await refreshStatus()
            settingsState.status = status
        }
    }

    private func settingsCall(_ done: String?, _ work: @escaping () async throws -> Void) {
        settingsState.busy = true
        settingsState.message = nil
        Task {
            do {
                try await work()
                settingsState.message = done
            } catch let error as BridgeError {
                settingsState.message = error.words
            } catch {
                settingsState.message = nil
            }
            settingsState.busy = false
            refreshSettings()
        }
    }

    func model(_ op: ModelOp) { settingsCall(nil) { try await self.bridge.model(op) } }
    func setCloudKey(_ key: String) { settingsCall("Key added.") { try await self.bridge.setCloudKey(key) } }
    func removeCloudKey() {
        settingsCall("Key removed.") {
            try await self.bridge.removeCloudKey()
            self.settings.live = .apple
        }
    }
    func setCloudLimit(_ words: Int) { settingsCall("Saved.") { try await self.bridge.setCloudLimit(words: words) } }

    /// The bridge's voice setup page (`GET /setup`), key step first, in the default browser.
    func openBridgeSetup() {
        guard let client = bridge as? BridgeClient,
              var comps = URLComponents(url: client.base.appendingPathComponent("/setup"), resolvingAgainstBaseURL: false) else { return }
        comps.queryItems = [URLQueryItem(name: "step", value: "speechify")]
        if let url = comps.url { NSWorkspace.shared.open(url) }
    }

    func connectBridge() {
        guard let client = bridge as? BridgeClient else { return }
        pairTask?.cancel()
        settingsState.message = "Click Allow on the bridge’s page. This connects on its own."
        pairTask = Task {
            do {
                // The page closes itself after Allow, a moment before the next claim lands; only stop a while later.
                try await client.pair { url in
                    self.allowWindow.show(url) { [weak self] in
                        Task { @MainActor in
                            try? await Task.sleep(nanoseconds: 4_000_000_000)
                            self?.pairTask?.cancel()
                        }
                    }
                }
                settingsState.message = "Connected."
            } catch is CancellationError {
                settingsState.message = nil
            } catch let error as BridgeError {
                settingsState.message = error == .unreachable ? "Can’t reach the bridge. Is it installed and running?" : error.words
            } catch {
                settingsState.message = nil
            }
            allowWindow.close()
            refreshSettings()
        }
    }

    func disconnectBridge() {
        guard let client = bridge as? BridgeClient else { return }
        Task {
            await client.disconnect()
            refreshSettings()
        }
    }
}
