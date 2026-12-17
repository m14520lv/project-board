// The real live and final engines behind LiveSession's protocols (D-187).
// - "apple": on macOS 26, SpeechAnalyzer with SpeechTranscriber (volatile results while you speak, then final ones);
//   on older macOS, SFSpeechRecognizer with on-device recognition required. Both run on this Mac only.
// - "cloud live": the bridge's WebSocket at /voice/live, which proxies the optional cloud engine with the person's own key.
// - "accurate": the bridge's POST /voice/transcribe with the whole clip, after the recording stops.
import AVFoundation
import Foundation
import Speech

enum AppleSpeech {
    /// The on-device engine for this macOS.
    static func make() -> LiveEngine {
        #if compiler(>=6.2)
        if #available(macOS 26.0, *), SpeechTranscriber.isAvailable { return AnalyzerLiveEngine() }
        #endif
        return RecognizerLiveEngine()
    }

    static var permission: SFSpeechRecognizerAuthorizationStatus { SFSpeechRecognizer.authorizationStatus() }

    static func requestPermission() async -> Bool {
        await withCheckedContinuation { cont in
            SFSpeechRecognizer.requestAuthorization { cont.resume(returning: $0 == .authorized) }
        }
    }
}

#if compiler(>=6.2)
@available(macOS 26.0, *)
final class AnalyzerLiveEngine: LiveEngine {
    let name = "apple"
    private var input: AsyncStream<AnalyzerInput>.Continuation?
    private var task: Task<Void, Never>?
    private var converter: PCMConverter?
    private var pending: [[Int16]] = []
    private var stopped = false
    private var cancelled = false
    private let lock = NSLock()

    func start(context: [String], onEvent: @escaping (LiveEvent) -> Void) {
        let (stream, continuation) = AsyncStream<AnalyzerInput>.makeStream()
        input = continuation
        task = Task { [weak self] in
            var settled = ""
            var volatile = ""
            func combined() -> String { (settled + volatile).trimmingCharacters(in: .whitespaces) }
            do {
                guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current) else {
                    return onEvent(.failed("unsupported_locale"))
                }
                let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults],
                                                    attributeOptions: [])
                if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                    try await request.downloadAndInstall()
                }
                let analyzer = SpeechAnalyzer(modules: [transcriber])
                if !context.isEmpty {
                    let ctx = AnalysisContext()
                    ctx.contextualStrings[.general] = Array(context.prefix(100))
                    try? await analyzer.setContext(ctx)
                }
                guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) else {
                    return onEvent(.failed("no_format"))
                }
                self?.ready(PCMConverter(to: format))
                let results = Task {
                    for try await result in transcriber.results {
                        let text = String(result.text.characters)
                        if result.isFinal {
                            settled += text
                            volatile = ""
                        } else {
                            volatile = text
                        }
                        onEvent(.partial(combined()))
                    }
                }
                try await analyzer.start(inputSequence: stream)
                await self?.waitForStop()
                if self?.cancelled ?? true {
                    await analyzer.cancelAndFinishNow()
                    results.cancel()
                    return
                }
                try await analyzer.finalizeAndFinishThroughEndOfInput()
                _ = try? await results.value
                onEvent(.final(combined()))
            } catch {
                onEvent(.failed("analyzer"))
            }
        }
    }

    private func ready(_ converter: PCMConverter) {
        lock.lock()
        self.converter = converter
        let backlog = pending
        pending = []
        lock.unlock()
        backlog.forEach(push)
    }

    private func push(_ samples: [Int16]) {
        guard let buffer = converter?.buffer(samples) else { return }
        input?.yield(AnalyzerInput(buffer: buffer))
    }

    func feed(_ samples: [Int16]) {
        lock.lock()
        if converter == nil {
            pending.append(samples)
            lock.unlock()
            return
        }
        lock.unlock()
        push(samples)
    }

    private var isDone: Bool {
        lock.lock()
        defer { lock.unlock() }
        return stopped || cancelled
    }

    private func waitForStop() async {
        while !Task.isCancelled && !isDone {
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
    }

    func stop() {
        lock.lock()
        stopped = true
        let backlog = converter == nil ? [] : pending
        lock.unlock()
        backlog.forEach(push)
        input?.finish()
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
        input?.finish()
    }
}
#endif

/// macOS 13–15: SFSpeechRecognizer, on-device only. A Mac whose recognizer can't run on-device gets no live words
/// (rather than sending audio to a server), and the accurate pass still runs.
final class RecognizerLiveEngine: LiveEngine {
    let name = "apple"
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private let converter = PCMConverter(to: AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!)
    private var cancelled = false

    func start(context: [String], onEvent: @escaping (LiveEvent) -> Void) {
        guard let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(), recognizer.isAvailable,
              recognizer.supportsOnDeviceRecognition, SFSpeechRecognizer.authorizationStatus() == .authorized
        else { return onEvent(.failed("unavailable")) }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        request.contextualStrings = Array(context.prefix(100))
        if #available(macOS 13.0, *) { request.addsPunctuation = true }
        self.request = request
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self, !self.cancelled else { return }
            if let result {
                let text = result.bestTranscription.formattedString
                onEvent(result.isFinal ? .final(text) : .partial(text))
            } else if error != nil {
                onEvent(.failed("recognizer"))
            }
        }
    }

    func feed(_ samples: [Int16]) {
        if let buffer = converter.buffer(samples) { request?.append(buffer) }
    }

    func stop() { request?.endAudio() }

    func cancel() {
        cancelled = true
        task?.cancel()
        request = nil
    }
}

/// The cloud live engine through the bridge's WebSocket. Any close before `done` is a fallback, so a dropped bridge
/// switches to the on-device engine with the audio replayed.
final class BridgeLiveEngine: NSObject, LiveEngine, URLSessionWebSocketDelegate {
    let name = "cloud live"
    private let request: URLRequest
    private var session: URLSession?
    private var socket: URLSessionWebSocketTask?
    private var onEvent: ((LiveEvent) -> Void)?
    private var finished = false
    private let lock = NSLock()
    private var dictionary: [String] = []
    private var field: [String: String] = [:]

    init(request: URLRequest) { self.request = request }

    func start(context: [String], onEvent: @escaping (LiveEvent) -> Void) {
        self.onEvent = onEvent
        dictionary = Array(context.prefix(200))
        let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
        let socket = session.webSocketTask(with: request)
        self.session = session
        self.socket = socket
        socket.resume()
        sendContext()
        receive()
    }

    /// The bridge takes a whole `context` message each time: the dictionary and, while dictating, the field.
    private func sendContext() {
        var message: [String: Any] = ["type": "context", "dictionary": dictionary]
        field.forEach { message[$0] = $1 }
        guard let socket, let data = try? JSONSerialization.data(withJSONObject: message), let text = String(data: data, encoding: .utf8) else { return }
        socket.send(.string(text)) { [weak self] error in if error != nil { self?.end(.fallback("socket")) } }
    }

    func setField(_ field: [String: String]) {
        guard !isFinished else { return }
        self.field = field
        sendContext()
    }

    private func receive() {
        socket?.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure:
                self.end(.fallback("socket"))
            case .success(let message):
                var data: Data?
                switch message {
                case .string(let s): data = s.data(using: .utf8)
                case .data(let d): data = d
                @unknown default: break
                }
                if let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] { self.handle(json) }
                if !self.isFinished { self.receive() }
            }
        }
    }

    private var isFinished: Bool {
        lock.lock()
        defer { lock.unlock() }
        return finished
    }

    private func handle(_ json: [String: Any]) {
        switch json["type"] as? String {
        case "partial":
            onEvent?(.partial(json["text"] as? String ?? ""))
        case "done":
            // `text` is the formatted final ("Hello there, Sam."); `transcript` the raw words, if that's all there is.
            let text = (json["text"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? json["transcript"] as? String ?? ""
            end(.final(text))
        case "fallback":
            end(.fallback(json["reason"] as? String ?? "fallback"))
        case "error":
            end(.fallback(json["code"] as? String ?? "error"))
        default:
            break
        }
    }

    private func end(_ event: LiveEvent) {
        lock.lock()
        if finished {
            lock.unlock()
            return
        }
        finished = true
        lock.unlock()
        onEvent?(event)
        socket?.cancel(with: .normalClosure, reason: nil)
        session?.finishTasksAndInvalidate()
    }

    func feed(_ samples: [Int16]) {
        guard !isFinished, let socket else { return }
        let data = samples.withUnsafeBufferPointer { Data(buffer: $0) }  // little-endian on every Mac
        socket.send(.data(data)) { [weak self] error in if error != nil { self?.end(.fallback("socket")) } }
    }

    func stop() {
        socket?.send(.string(#"{"type":"close"}"#)) { [weak self] error in if error != nil { self?.end(.fallback("socket")) } }
    }

    func cancel() {
        lock.lock()
        finished = true
        lock.unlock()
        onEvent = nil
        socket?.cancel(with: .goingAway, reason: nil)
        session?.invalidateAndCancel()
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
                    reason: Data?)
    {
        end(.fallback("closed"))
    }
}

/// The accurate final pass on the bridge.
final class BridgeAccurateEngine: FinalEngine {
    private let bridge: VoiceBridge
    init(bridge: VoiceBridge) { self.bridge = bridge }
    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String {
        try await bridge.transcribe(samples, terms: terms)
    }
}
