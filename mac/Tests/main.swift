// Unit tests for mac/Sources/Logic (D-187), compiled with those files into one binary by mac/test-unit.sh. A plain
// executable rather than XCTest, so the Command Line Tools alone run it, in CI and on any Mac. No microphone, no network.
import Foundation

var failures = 0
var count = 0

func check(_ ok: @autoclosure () -> Bool, _ message: String, file: String = #fileID, line: Int = #line) {
    count += 1
    if !ok() {
        failures += 1
        print("  FAIL \(file):\(line) \(message)")
    }
}

func eq<T: Equatable>(_ a: T, _ b: T, _ message: String = "", file: String = #fileID, line: Int = #line) {
    check(a == b, "\(message) expected \(b), got \(a)", file: file, line: line)
}

func test(_ name: String, _ body: () throws -> Void) {
    let before = failures
    do { try body() } catch { failures += 1; print("  FAIL threw \(error)") }
    print(failures == before ? "ok   \(name)" : "FAIL \(name)")
}

@MainActor
func testAsync(_ name: String, _ body: () async throws -> Void) async {
    let before = failures
    do { try await body() } catch { failures += 1; print("  FAIL threw \(error)") }
    print(failures == before ? "ok   \(name)" : "FAIL \(name)")
}

// MARK: Word diff

test("live words keep their ids while they stay; new words get new ids") {
    var t = LiveTranscript()
    eq(t.update("tell"), 1)
    eq(t.update("tell sam"), 1)
    eq(t.update("tell sam the"), 1)
    eq(t.words.map(\.id), [0, 1, 2])
    eq(t.update("tell sam the deck"), 1)
    eq(t.words.map(\.id), [0, 1, 2, 3])
    check(t.words.allSatisfy { !$0.isFinal }, "live words are secondary until settled")
}

test("a changed word in the middle animates alone; the tail stays") {
    var t = LiveTranscript()
    t.update("tell sam the deck is ready")
    let before = t.words.map(\.id)
    eq(t.update("tell Sam the deck is ready"), 1)
    let after = t.words.map(\.id)
    eq(after[0], before[0])
    check(after[1] != before[1], "the changed word gets a new id")
    eq(Array(after[2...]), Array(before[2...]))
}

test("a shorter hypothesis drops words; an empty one clears") {
    var t = LiveTranscript()
    t.update("one two three")
    eq(t.update("one two"), 0)
    eq(t.words.map(\.text), ["one", "two"])
    t.update("")
    eq(t.words.count, 0)
}

test("repeated words align in order") {
    var t = LiveTranscript()
    t.update("no no no")
    let ids = t.words.map(\.id)
    t.update("no no no no")
    eq(Array(t.words.map(\.id).prefix(3)), ids)
}

test("whitespace and newlines split the same way") {
    eq(Words.split("  a \n b\tc  "), ["a", "b", "c"])
    eq(Words.key("Sam,"), "sam")
    eq(Words.key("don’t"), "don't")
    eq(Words.key("—"), "—")
}

// MARK: Settle to final

test("matching words keep their place and turn primary; corrections cross-fade in place") {
    var t = LiveTranscript()
    t.update("send sam the dock by friday")
    let ids = t.words.map(\.id)
    let s = t.settle(final: "Send Sam the doc by Friday.")
    eq(t.words.map(\.text), ["Send", "Sam", "the", "doc", "by", "Friday."])
    eq(t.words.map(\.id), ids, "every word keeps its slot")
    check(t.words.allSatisfy(\.isFinal), "all final")
    eq(s, SettleSummary(matched: 5, corrected: 1, inserted: 0, removed: 0))
    eq(t.words[3].replaced, "dock")
    eq(t.words[2].replaced, nil, "an unchanged word doesn't cross-fade")
    eq(t.words[0].replaced, "send", "a case change cross-fades too")
}

test("extra final words are inserted; extra live words leave") {
    var t = LiveTranscript()
    t.update("remind me to call")
    let s = t.settle(final: "Remind me to call Dana tomorrow")
    eq(s.inserted, 2)
    eq(t.words.count, 6)
    var u = LiveTranscript()
    u.update("uh so remind me um to call")
    let r = u.settle(final: "Remind me to call")
    eq(r.matched, 4)
    eq(r.removed, 3)
    eq(u.words.map(\.text), ["Remind", "me", "to", "call"])
}

test("settling onto nothing inserts everything; an empty final clears") {
    var t = LiveTranscript()
    let s = t.settle(final: "hello there")
    eq(s.inserted, 2)
    var u = LiveTranscript()
    u.update("hello")
    let r = u.settle(final: "")
    eq(r.removed, 1)
    eq(u.words.count, 0)
}

test("a gap with more live than final words pairs in order") {
    var t = LiveTranscript()
    t.update("ask for the gray blue chart")
    let s = t.settle(final: "ask for the graph chart")
    eq(s.corrected, 1)
    eq(s.removed, 1)
    eq(t.words.map(\.text), ["ask", "for", "the", "graph", "chart"])
    eq(t.words[3].replaced, "gray")
}

test("long transcripts align without the quadratic table") {
    var t = LiveTranscript()
    let long = (0..<600).map { "w\($0)" }.joined(separator: " ")
    t.update(long)
    t.update(long + " end")
    eq(t.words.count, 601)
    eq(t.words[0].id, 0)
}

// MARK: Hotkey state machine

test("hold: press starts, release stops") {
    var m = HotKeyMachine(mode: .hold)
    eq(m.handle(.down(0)), .start)
    eq(m.handle(.speech(0.5)), nil)
    eq(m.handle(.tick(1)), nil)
    eq(m.handle(.up(2)), .stop(.released))
    eq(m.state, .idle)
    eq(m.handle(.up(2.1)), nil)
}

test("hold: a quick tap latches, then silence stops it") {
    var m = HotKeyMachine(mode: .hold)
    eq(m.handle(.down(0)), .start)
    eq(m.handle(.up(0.2)), nil)
    eq(m.state, .latched(since: 0))
    eq(m.handle(.speech(1)), nil)
    eq(m.handle(.tick(2.4)), nil)
    eq(m.handle(.tick(2.5)), .stop(.silence))
}

test("hold: no silence stop while the key is held") {
    var m = HotKeyMachine(mode: .hold)
    _ = m.handle(.down(0))
    _ = m.handle(.speech(0.5))
    eq(m.handle(.tick(10)), nil)
    eq(m.handle(.tick(300)), .stop(.maxLength))
}

test("tap: press starts, the next press stops, releases are ignored") {
    var m = HotKeyMachine(mode: .tap)
    eq(m.handle(.down(0)), .start)
    eq(m.handle(.up(0.1)), nil)
    eq(m.handle(.speech(0.5)), nil)
    eq(m.handle(.down(1)), .stop(.tappedAgain))
    eq(m.handle(.up(1.1)), nil)
}

test("tap: silence counts only after speech; nothing heard cancels") {
    var m = HotKeyMachine(mode: .tap)
    _ = m.handle(.down(0))
    eq(m.handle(.tick(3)), nil)
    eq(m.handle(.tick(8)), .cancel(.nothingHeard))
    var n = HotKeyMachine(mode: .tap)
    _ = n.handle(.down(0))
    _ = n.handle(.speech(5))
    _ = n.handle(.speech(6))
    eq(n.handle(.tick(7)), nil)
    eq(n.handle(.tick(7.6)), .stop(.silence))
}

test("Esc cancels in any recording state; typing cancels a modifier-only press") {
    var m = HotKeyMachine(mode: .hold)
    _ = m.handle(.down(0))
    eq(m.handle(.escape), .cancel(.escape))
    eq(m.handle(.escape), nil)
    _ = m.handle(.down(1))
    eq(m.handle(.otherKey(1.1)), .cancel(.typing))
    _ = m.handle(.down(2))
    eq(m.handle(.otherKey(3)), nil, "after the quick-tap window a key doesn't cancel")
    var t = HotKeyMachine(mode: .tap)
    _ = t.handle(.down(0))
    eq(t.handle(.escape), .cancel(.escape))
}

test("a start without a key behaves like tap") {
    var m = HotKeyMachine(mode: .hold)
    eq(m.startLatched(at: 0), .start)
    eq(m.startLatched(at: 0), nil)
    _ = m.handle(.speech(1))
    eq(m.handle(.tick(2.6)), .stop(.silence))
}

// MARK: Silence detector

test("silence detector: speech needs two loud frames; the level rises fast and falls slowly") {
    var d = SilenceDetector()
    eq(SilenceDetector.decibels([]), -100)
    eq(SilenceDetector.decibels([0, 0, 0]), -100)
    check(abs(SilenceDetector.decibels([Int16](repeating: 16384, count: 160)) - -6.02) < 0.1, "half scale is −6 dB")
    for _ in 0..<20 { check(!d.feed(decibels: -70), "quiet room") }
    check(!d.feed(decibels: -20), "one loud frame isn't speech")
    check(d.feed(decibels: -20), "two are")
    let high = d.level
    check(high > 0.5, "level rises")
    _ = d.feed(decibels: -80)
    check(d.level > high * 0.7, "and falls slowly")
}

// MARK: Spoken commands

test("spoken commands") {
    eq(SpokenCommand.parse("Send it."), .send)
    eq(SpokenCommand.parse("yes, send it please"), .send)
    eq(SpokenCommand.parse("Go ahead"), .send)
    eq(SpokenCommand.parse("cancel"), .cancel)
    eq(SpokenCommand.parse("Never mind."), .cancel)
    eq(SpokenCommand.parse("make it see you at noon"), .change("See you at noon"))
    eq(SpokenCommand.parse("Make it say Friday works."), .change("Friday works"))
    eq(SpokenCommand.parse("change the message to running late"), .change("Running late"))
    eq(SpokenCommand.parse("Change to Sam Lee."), .recipient("Sam Lee"))
    eq(SpokenCommand.parse("change it to @alex"), .recipient("alex"))
    eq(SpokenCommand.parse("discard"), .cancel)
    eq(SpokenCommand.parse("send the deck to Sam"), nil)
    eq(SpokenCommand.parse(""), nil)
    eq(SpokenCommand.parse("yes"), nil)
}

// MARK: Contract decoding

test("voice status decodes the contract and tolerates missing fields") {
    let json = """
    {"slack":{"canSend":true},"live":{"apple":true,"speechify":{"connected":true,"last4":"ab12","wordsUsed":1200,"wordLimit":500000,
    "resetsAt":"2027-01-01T00:00:00Z"}},"accurate":{"state":"downloading","source":"own","progress":{"bytes":1.2e9,"total":3e9},"loaded":false},
    "labels":{"speechify":"Cloud A","accurate":"Model B"}}
    """
    let s = try JSONDecoder().decode(VoiceStatus.self, from: Data(json.utf8))
    eq(s.canSendSlack, true)
    eq(s.wordsLeft, 498_800)
    eq(s.cloudUsable, true)
    eq(s.accurateReady, false)
    eq(s.accurate?.progress?.total, 3e9)
    let empty = try JSONDecoder().decode(VoiceStatus.self, from: Data("{}".utf8))
    eq(empty.cloudUsable, false)
    eq(empty.canSendSlack, false)
    let spent = try JSONDecoder().decode(VoiceStatus.self, from: Data(#"{"live":{"speechify":{"connected":true,"wordsUsed":10,"wordLimit":10}}}"#.utf8))
    eq(spent.cloudUsable, false, "no words left")
}

test("intent actions decode, unknown types are skipped, and round-trip to the board's JSON") {
    let json = """
    {"actions":[{"type":"slack_message","to":{"kind":"dm","ids":["U1"],"labels":["Sam Lee"]},"text":"Deck is ready"},
    {"type":"todo","cardId":"c1","text":"Call Dana","due":"2026-12-18","repeat":"weekly"},
    {"type":"note","cardId":null,"text":"Idea"},{"type":"status_draft","cardId":"c2"},{"type":"future_thing","x":1}]}
    """
    let a = try JSONDecoder().decode(IntentAnswer.self, from: Data(json.utf8)).actions
    eq(a.count, 4)
    eq(a[0], .slack(to: Recipient(kind: "dm", ids: ["U1"], labels: ["Sam Lee"]), text: "Deck is ready"))
    eq(a[1], .todo(cardId: "c1", text: "Call Dana", due: "2026-12-18", repeats: "weekly"))
    eq(a[2], .note(cardId: nil, text: "Idea"))
    eq(a[3].cardId, "c2")
    eq(a[1].json["repeat"] as? String, "weekly")
    check(a[2].json["cardId"] is NSNull, "a null card id stays null")
    check(JSONSerialization.isValidJSONObject(a[0].json), "valid JSON")
}

test("slack send results: epoch ms, ISO, and the fallback") {
    let ms = try JSONDecoder().decode(SlackSendResult.self, from: Data(#"{"ok":true,"channel":"D1","ts":"1.2","undoUntil":1800000000000}"#.utf8))
    eq(ms.undoUntil, Date(timeIntervalSince1970: 1_800_000_000))
    let iso = try JSONDecoder().decode(SlackSendResult.self, from: Data(#"{"ok":true,"undoUntil":"2027-01-15T08:00:00.000Z"}"#.utf8))
    check(iso.undoUntil != nil, "ISO date")
    let no = try JSONDecoder().decode(SlackSendResult.self, from: Data(#"{"ok":false,"reason":"missing_scope","fallback":{"deepLink":"slack://user?id=U1"}}"#.utf8))
    eq(no.ok, false)
    eq(no.fallback?.deepLink, "slack://user?id=U1")
}

test("the bridge's own answers: an ISO undoUntil, unresolved names, and a refused send") {
    // As src/slack.js and src/voice.js answer today.
    let sent = try JSONDecoder().decode(SlackSendResult.self, from: Data(#"{"ok":true,"channel":"D1","ts":"1700000000.000200","undoUntil":"2027-01-15T08:00:10.123Z"}"#.utf8))
    eq(sent.undoUntil, ISO8601DateFormatter.lenient("2027-01-15T08:00:10.123Z"))
    check(sent.undoUntil!.timeIntervalSince1970 > 1_800_000_000, "parsed, not dropped")
    let json = #"{"actions":[{"type":"slack_message","to":{"kind":"users","ids":["USAM"],"labels":["Sam Lee"],"unresolved":["Pat"]},"text":"Hi"}]}"#
    guard case .slack(let to, _) = try JSONDecoder().decode(IntentAnswer.self, from: Data(json.utf8)).actions[0] else { return check(false, "slack") }
    eq(to.unresolved, ["Pat"])
    let refused = try JSONDecoder().decode(SlackSendResult.self, from: Data(#"{"ok":false,"reason":"needs_connect"}"#.utf8))
    eq(refused.fallback, nil)
    eq(VoiceWords.sendFailure(refused.reason), "Connect Slack on the bridge first, or copy it and send it in Slack.")
}

test("unresolved names: shown as no match, and Send waits until each is removed or replaced") {
    var d = SlackDraft(Recipient(kind: "users", ids: ["USAM"], labels: ["Sam Lee"], unresolved: ["Pat", "Robin"]))
    eq(SlackDraft.unmatched("Pat"), "No Slack match for Pat")
    eq(d.canSend(text: "Hi"), false, "never quietly to fewer people")
    eq(d.blocker(text: "Hi"), "No Slack match for Pat. Remove it or add the right person.")
    d.dropUnresolved(at: 0)
    eq(d.unresolved, ["Robin"])
    d.add(id: "UROB", label: "Robin Park")
    eq(d.unresolved, [], "an added person stands in for the next unmatched name")
    eq(d.ids, ["USAM", "UROB"])
    eq(d.kind, "users")
    eq(d.canSend(text: "Hi"), true)
    eq(d.canSend(text: "  "), false)
    eq(d.recipient, Recipient(kind: "users", ids: ["USAM", "UROB"], labels: ["Sam Lee", "Robin Park"]))

    var none = SlackDraft(Recipient(kind: "user", ids: [], labels: [], unresolved: ["Sam"]))
    eq(none.blocker(text: "Hi"), "No Slack match for Sam. Remove it or add the right person.")
    none.dropUnresolved(at: 0)
    eq(none.blocker(text: "Hi"), "Add who it goes to.")
    none.replace(id: "USAM", label: "Sam Lee")
    eq(none.blocker(text: "Hi"), nil)

    var channel = SlackDraft(kind: "channel", ids: ["C1"], labels: ["#launch"], unresolved: ["design"])
    channel.add(id: "U1", label: "Dana")
    eq(channel, SlackDraft(kind: "user", ids: ["U1"], labels: ["Dana"]), "a person makes a channel message a DM")
    channel.remove(at: 0)
    eq(channel.ids, [])
    eq(channel.canSend(text: "Hi"), false)
}

test("bridge codes become words, and never show themselves") {
    for reason in ["not_allowed", "not_postable", "upstream", "rate_limited", "needs_connect", nil] {
        let w = VoiceWords.sendFailure(reason)
        check(!w.contains("_") && w.contains("Slack"), "send \(reason ?? "nil"): \(w)")
    }
    for code in ["not_ready", "not_found", "rate_limited", "needs_connect", "needs_login", "needs_network", "upstream", "busy", "expired", "something_new", nil] {
        let w = VoiceWords.bridgeError(code, status: 409)
        check(!w.contains("_"), "error \(code ?? "nil"): \(w)")
    }
    eq(VoiceWords.bridgeError("not_ready", status: 409), "Accurate transcription isn’t ready yet.")
    check(VoiceWords.bridgeError("busy", status: 409) != VoiceWords.bridgeError("not_ready", status: 409), "a busy 409 isn't 'not ready'")
    for reason in ["bad_key", "invalid_key", "insufficient_scope", "no_dictation_access", "payment_required", "network", "keychain", "upstream", nil] {
        check(!VoiceWords.cloudKey(reason).contains("_"), "key \(reason ?? "nil")")
    }
    for code in ["disk_space", "no_registry", "runtime_failed", "download_failed", "verify_failed", nil] {
        check(!VoiceWords.model(code).contains("_"), "model \(code ?? "nil")")
    }
    for reason in ["no_key", "quota", "invalid_key", "insufficient_scope", "payment_required", "no_access", "rate_limited", "unavailable", "network", "socket", nil] {
        let w = VoiceWords.liveFallback(reason, label: "Cloud A")
        check(w.contains("Cloud A") && w.contains("this Mac’s engine") && !w.contains("_"), "fallback \(reason ?? "nil"): \(w)")
    }
    eq(VoiceWords.ready(source: "shared", sharedName: "Notes"), "Ready · Using Notes’s copy")
    eq(VoiceWords.ready(source: "shared", sharedName: nil), "Ready · Using another app’s copy")
    eq(VoiceWords.ready(source: "own", sharedName: "Notes"), "Ready")
}

test("people: a list or a wrapped list, with whatever name field is there") {
    eq(Person.decodeList(Data(#"[{"id":"U1","label":"Sam"},{"id":"U2","realName":"Dana"}]"#.utf8)).map(\.label), ["Sam", "Dana"])
    eq(Person.decodeList(Data(#"{"people":[{"id":"U3","name":"lee"}]}"#.utf8)).map(\.id), ["U3"])
    eq(Person.decodeList(Data("nope".utf8)), [])
}

test("final text: accurate wins, else the live final as a quick transcript") {
    eq(FinalTranscript.choose(accurate: " Hi Sam. ", live: "hi sam"), FinalTranscript(text: "Hi Sam.", source: .accurate))
    eq(FinalTranscript.choose(accurate: nil, live: "hi sam "), FinalTranscript(text: "hi sam", source: .quick))
    eq(FinalTranscript.choose(accurate: "  ", live: "hi"), FinalTranscript(text: "hi", source: .quick))
}

// MARK: Engine fallback (fake engines)

final class FakeEngine: LiveEngine {
    let name: String
    var fed: [Int16] = []
    var started = 0, stopped = 0, cancelled = 0
    var context: [String] = []
    var emit: ((LiveEvent) -> Void)?
    /// What `stop()` answers; nil answers nothing (a hung engine).
    var finalText: String?
    init(_ name: String, final: String? = nil) { self.name = name; self.finalText = final }
    func start(context: [String], onEvent: @escaping (LiveEvent) -> Void) { started += 1; self.context = context; emit = onEvent }
    func feed(_ samples: [Int16]) { fed += samples }
    func stop() { stopped += 1; if let finalText { emit?(.final(finalText)) } }
    func cancel() { cancelled += 1 }
}

final class FakeFinal: FinalEngine {
    var result: Result<String, Error>
    var delay: TimeInterval
    var got: [Int16] = []
    var terms: [String] = []
    init(_ result: Result<String, Error>, delay: TimeInterval = 0) { self.result = result; self.delay = delay }
    func transcribe(_ samples: [Int16], terms: [String]) async throws -> String {
        got = samples
        self.terms = terms
        if delay > 0 { try await Task.sleep(nanoseconds: UInt64(delay * 1e9)) }
        return try result.get()
    }
}

struct NotReady: Error {}

func drain(_ q: DispatchQueue) { q.sync {} }

test("hypotheses flow from the engine with its name") {
    let q = DispatchQueue(label: "t1")
    let cloud = FakeEngine("cloud live")
    var seen: [Hypothesis] = []
    let s = LiveSession(primary: cloud, fallback: { nil }, context: ["Launch"], queue: q, onHypothesis: { seen.append($0) })
    q.sync { s.start(); s.feed([1, 2]) }
    cloud.emit?(.partial("hello"))
    drain(q)
    eq(seen, [Hypothesis(text: "hello", engine: "cloud live")])
    eq(cloud.context, ["Launch"])
    eq(cloud.fed, [1, 2])
}

test("a fallback switches to the on-device engine once and replays the clip") {
    let q = DispatchQueue(label: "t2")
    let cloud = FakeEngine("cloud live")
    let apple = FakeEngine("apple")
    var switches: [String] = []
    var seen: [String] = []
    let s = LiveSession(primary: cloud, fallback: { apple }, context: [], queue: q, onHypothesis: { seen.append($0.engine + ":" + $0.text) },
                        onSwitch: { switches.append("\($0)/\($1)") })
    q.sync { s.start(); s.feed([1, 2, 3]) }
    cloud.emit?(.partial("hel"))
    cloud.emit?(.fallback("quota"))
    drain(q)
    eq(switches, ["apple/quota"])
    eq(apple.fed, [1, 2, 3], "replayed")
    eq(cloud.cancelled, 1)
    q.sync { s.feed([4]) }
    eq(apple.fed, [1, 2, 3, 4])
    eq(cloud.fed, [1, 2, 3], "the old engine gets nothing more")
    cloud.emit?(.partial("late words"))
    apple.emit?(.partial("hello"))
    drain(q)
    eq(seen, ["cloud live:hel", "apple:hello"], "the old engine's late events are dropped")
    apple.emit?(.failed("crash"))
    drain(q)
    eq(switches.count, 1, "only one switch")
}

test("a fallback during stop stops the new engine too, and its final wins") {
    let q = DispatchQueue(label: "t3")
    let cloud = FakeEngine("cloud live")
    let apple = FakeEngine("apple", final: "hello world")
    let s = LiveSession(primary: cloud, fallback: { apple }, context: [], queue: q, onHypothesis: { _ in })
    q.sync { s.start(); s.feed([9]) }
    var final: String?
    q.sync { s.stop(timeout: 5) { final = $0 } }
    cloud.emit?(.failed("socket"))
    drain(q)
    drain(q)
    eq(apple.stopped, 1)
    eq(final, "hello world")
}

test("a hung engine times out to the last hypothesis") {
    let q = DispatchQueue(label: "t4")
    let apple = FakeEngine("apple")
    let s = LiveSession(primary: apple, fallback: { nil }, context: [], queue: q, onHypothesis: { _ in })
    q.sync { s.start() }
    apple.emit?(.partial("almost there"))
    let done = DispatchSemaphore(value: 0)
    var final: String?
    q.sync { s.stop(timeout: 0.05) { final = $0; done.signal() } }
    eq(done.wait(timeout: .now() + 2), .success)
    eq(final, "almost there")
}

test("no engine at all still finishes, with the clip kept for the accurate pass") {
    let q = DispatchQueue(label: "t5")
    let s = LiveSession(primary: nil, fallback: { nil }, context: [], queue: q, onHypothesis: { _ in })
    q.sync { s.start(); s.feed([5, 6]) }
    var final: String?
    q.sync { s.stop { final = $0 } }
    eq(final, "")
    eq(s.clipSnapshot, [5, 6])
}

await testAsync("finishing: the accurate pass gets the whole clip and wins") {
    let q = DispatchQueue(label: "t6")
    let apple = FakeEngine("apple", final: "hi sam")
    let s = LiveSession(primary: apple, fallback: { nil }, context: [], queue: q, onHypothesis: { _ in })
    q.sync { s.start(); s.feed([1, 2, 3]) }
    let acc = FakeFinal(.success("Hi Sam."))
    let r = await s.finishTranscript(accurate: acc, terms: ["Sam"])
    eq(r, FinalTranscript(text: "Hi Sam.", source: .accurate))
    eq(acc.got, [1, 2, 3])
    eq(acc.terms, ["Sam"])
}

await testAsync("finishing: not ready, an error, or too slow falls back to the quick transcript") {
    for final in [FakeFinal(.failure(NotReady())), FakeFinal(.success("late"), delay: 1)] {
        let q = DispatchQueue(label: "t7")
        let apple = FakeEngine("apple", final: "hi sam")
        let s = LiveSession(primary: apple, fallback: { nil }, context: [], queue: q, onHypothesis: { _ in })
        q.sync { s.start(); s.feed([1]) }
        let r = await s.finishTranscript(accurate: final, terms: [], accurateTimeout: 0.1)
        eq(r, FinalTranscript(text: "hi sam", source: .quick))
    }
    let q = DispatchQueue(label: "t8")
    let apple = FakeEngine("apple", final: "only live")
    let s = LiveSession(primary: apple, fallback: { nil }, context: [], queue: q, onHypothesis: { _ in })
    q.sync { s.start(); s.feed([1]) }
    eq(await s.finishTranscript(accurate: nil, terms: []).source, .quick)
}

test("cancel drops the clip and silences the engine") {
    let q = DispatchQueue(label: "t9")
    let apple = FakeEngine("apple")
    var seen = 0
    let s = LiveSession(primary: apple, fallback: { nil }, context: [], queue: q, onHypothesis: { _ in seen += 1 })
    q.sync { s.start(); s.feed([1]); s.cancel() }
    apple.emit?(.partial("x"))
    drain(q)
    eq(seen, 0)
    eq(apple.cancelled, 1)
    eq(s.clipSnapshot, [])
}

print("\(count) checks, \(failures) failed")
exit(failures == 0 ? 0 : 1)
