// Microphone capture for voice (D-187): AVAudioEngine's input, converted to 16 kHz mono 16-bit, handed over in ~100 ms
// chunks on a background queue with the chunk's level. Audio stays in memory; nothing is written to disk. The engine
// exists only while recording, so nothing runs at rest and the mic indicator goes away at once.
import AVFoundation

enum CaptureError: Error {
    case noInput
    case denied
}

final class AudioCapture {
    let queue: DispatchQueue
    private var engine: AVAudioEngine?
    private let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!

    init(queue: DispatchQueue) { self.queue = queue }

    var isRunning: Bool { engine != nil }

    static var permission: AVAuthorizationStatus { AVCaptureDevice.authorizationStatus(for: .audio) }

    static func requestPermission() async -> Bool {
        await withCheckedContinuation { cont in AVCaptureDevice.requestAccess(for: .audio) { cont.resume(returning: $0) } }
    }

    /// Starts the mic. `onChunk` runs on `queue` with the samples and their level in dBFS.
    func start(onChunk: @escaping ([Int16], Double) -> Void) throws {
        guard Self.permission == .authorized else { throw CaptureError.denied }
        stop()
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, let converter = AVAudioConverter(from: format, to: target) else {
            throw CaptureError.noInput
        }
        converter.downmix = true
        let ratio = target.sampleRate / format.sampleRate
        let queue = self.queue
        let target = self.target
        input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 10), format: format) { buffer, _ in
            let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio + 32)
            guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
            var given = false
            var error: NSError?
            converter.convert(to: out, error: &error) { _, status in
                if given {
                    status.pointee = .noDataNow
                    return nil
                }
                given = true
                status.pointee = .haveData
                return buffer
            }
            guard error == nil, let data = out.int16ChannelData, out.frameLength > 0 else { return }
            let samples = Array(UnsafeBufferPointer(start: data[0], count: Int(out.frameLength)))
            queue.async { onChunk(samples, SilenceDetector.decibels(samples)) }
        }
        engine.prepare()
        try engine.start()
        self.engine = engine
    }

    func stop() {
        guard let engine else { return }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        self.engine = nil
    }
}

/// 16 kHz mono samples as buffers in another format (Float32 for the older recognizer, or the analyzer's own format).
/// One converter per stream, so resampling carries across chunks.
final class PCMConverter {
    let format: AVAudioFormat
    private let source = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
    private let converter: AVAudioConverter?

    init(to format: AVAudioFormat) {
        self.format = format
        converter = format == source ? nil : AVAudioConverter(from: source, to: format)
    }

    func buffer(_ samples: [Int16]) -> AVAudioPCMBuffer? {
        guard !samples.isEmpty, let src = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: AVAudioFrameCount(samples.count)) else { return nil }
        src.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { src.int16ChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
        guard let converter else { return src }
        let capacity = AVAudioFrameCount(Double(samples.count) * format.sampleRate / 16_000 + 32)
        guard let out = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { return nil }
        var given = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if given {
                status.pointee = .noDataNow
                return nil
            }
            given = true
            status.pointee = .haveData
            return src
        }
        return error == nil ? out : nil
    }
}
