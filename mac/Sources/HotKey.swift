// The global voice shortcut (D-187). Two kinds:
// - A key combination (⌃⌥Space, say) through Carbon's RegisterEventHotKey, which reports press and release and needs no
//   permission.
// - A single modifier (Right Option, the default) through NSEvent flagsChanged monitors. macOS delivers other apps' key
//   events only to apps allowed under Privacy & Security → Accessibility, so until that's allowed the app also listens
//   for ⌃⌥Space, and onboarding and Settings say so.
// Esc and ⌘Y (history) are registered as hot keys only while a recording or the panel is up, so they're never taken
// from other apps at rest.
import AppKit
import ApplicationServices
import Carbon.HIToolbox

enum ModifierKey: String, Codable, CaseIterable {
    case rightOption, rightCommand, rightControl, rightShift

    var keyCode: UInt16 {
        switch self {
        case .rightOption: return UInt16(kVK_RightOption)
        case .rightCommand: return UInt16(kVK_RightCommand)
        case .rightControl: return UInt16(kVK_RightControl)
        case .rightShift: return UInt16(kVK_RightShift)
        }
    }

    /// The device-dependent bit for the right-hand key (IOKit's NX_DEVICER*KEYMASK), so the left key never triggers.
    var deviceMask: UInt {
        switch self {
        case .rightOption: return 0x40
        case .rightCommand: return 0x10
        case .rightControl: return 0x2000
        case .rightShift: return 0x04
        }
    }

    var title: String {
        switch self {
        case .rightOption: return "Right Option (⌥)"
        case .rightCommand: return "Right Command (⌘)"
        case .rightControl: return "Right Control (⌃)"
        case .rightShift: return "Right Shift (⇧)"
        }
    }
}

enum Shortcut: Codable, Equatable {
    case modifier(ModifierKey)
    /// A virtual key code and Carbon modifier flags (`cmdKey`, `optionKey`, …).
    case combo(keyCode: UInt32, modifiers: UInt32)

    static let standard = Shortcut.modifier(.rightOption)
    /// Works without any permission; used beside a modifier-only shortcut until Accessibility is allowed.
    static let fallback = Shortcut.combo(keyCode: UInt32(kVK_Space), modifiers: UInt32(controlKey | optionKey))
    static let presets: [Shortcut] = [
        .modifier(.rightOption), .modifier(.rightCommand), .fallback,
        .combo(keyCode: UInt32(kVK_Space), modifiers: UInt32(optionKey)),
        .combo(keyCode: UInt32(kVK_F5), modifiers: 0),
    ]

    var needsAccessibility: Bool {
        if case .modifier = self { return true }
        return false
    }

    var title: String {
        switch self {
        case .modifier(let key): return key.title
        case .combo(let code, let mods):
            var s = ""
            if mods & UInt32(controlKey) != 0 { s += "⌃" }
            if mods & UInt32(optionKey) != 0 { s += "⌥" }
            if mods & UInt32(shiftKey) != 0 { s += "⇧" }
            if mods & UInt32(cmdKey) != 0 { s += "⌘" }
            return s + Shortcut.keyName(code)
        }
    }

    static func keyName(_ code: UInt32) -> String {
        let named: [Int: String] = [kVK_Space: "Space", kVK_Return: "Return", kVK_Tab: "Tab", kVK_F1: "F1", kVK_F2: "F2", kVK_F3: "F3",
                                    kVK_F4: "F4", kVK_F5: "F5", kVK_F6: "F6", kVK_F7: "F7", kVK_F8: "F8", kVK_F9: "F9", kVK_F10: "F10",
                                    kVK_F11: "F11", kVK_F12: "F12", kVK_F13: "F13", kVK_F14: "F14", kVK_F15: "F15", kVK_ANSI_Grave: "`"]
        if let name = named[Int(code)] { return name }
        let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue()
        guard let source, let ptr = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return "Key \(code)" }
        let layout = unsafeBitCast(ptr, to: CFData.self)
        let bytes = unsafeBitCast(CFDataGetBytePtr(layout), to: UnsafePointer<UCKeyboardLayout>.self)
        var dead: UInt32 = 0
        var chars = [UniChar](repeating: 0, count: 4)
        var len = 0
        UCKeyTranslate(bytes, UInt16(code), UInt16(kUCKeyActionDisplay), 0, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysBit),
                       &dead, chars.count, &len, &chars)
        return len > 0 ? String(utf16CodeUnits: chars, count: len).uppercased() : "Key \(code)"
    }

    /// A key combination from a key-down event in the recorder; nil without a modifier (except function keys).
    static func from(event: NSEvent) -> Shortcut? {
        var mods: UInt32 = 0
        let f = event.modifierFlags
        if f.contains(.control) { mods |= UInt32(controlKey) }
        if f.contains(.option) { mods |= UInt32(optionKey) }
        if f.contains(.shift) { mods |= UInt32(shiftKey) }
        if f.contains(.command) { mods |= UInt32(cmdKey) }
        let code = UInt32(event.keyCode)
        let isFunction = (UInt32(kVK_F1)...UInt32(kVK_F20)).contains(code) || [kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7,
                                                                             kVK_F8, kVK_F9, kVK_F10, kVK_F11, kVK_F12].map(UInt32.init).contains(code)
        guard mods != 0 || isFunction, code != UInt32(kVK_Escape) else { return nil }
        return .combo(keyCode: code, modifiers: mods)
    }
}

enum Accessibility {
    static var trusted: Bool { AXIsProcessTrusted() }
    static func prompt() {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        _ = AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
    }
    static func openSettings() {
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
    }
}

final class HotKeyCenter {
    var onDown: (() -> Void)?
    var onUp: (() -> Void)?
    var onEscape: (() -> Void)?
    var onOtherKey: (() -> Void)?
    var onHistory: (() -> Void)?

    private(set) var shortcut: Shortcut = .standard
    private var handler: EventHandlerRef?
    private var refs: [UInt32: EventHotKeyRef] = [:]
    private var monitors: [Any] = []
    private var modifierDown = false
    private var axObserver: NSObjectProtocol?

    private static let signature: OSType = 0x5042_7663  // 'PBvc'
    private static let mainID: UInt32 = 1, fallbackID: UInt32 = 2, escapeID: UInt32 = 3, historyID: UInt32 = 4

    /// True when the configured modifier-only shortcut can't work yet and ⌃⌥Space stands in.
    var usingFallback: Bool { shortcut.needsAccessibility && !Accessibility.trusted }

    func install(_ shortcut: Shortcut) {
        uninstall()
        self.shortcut = shortcut
        installHandler()
        switch shortcut {
        case .combo(let code, let mods):
            register(Self.mainID, code, mods)
        case .modifier(let key):
            installModifier(key)
            if !Accessibility.trusted, case .combo(let code, let mods) = Shortcut.fallback { register(Self.fallbackID, code, mods) }
            // Allowing the app in Accessibility posts this; re-install so the fallback goes away.
            axObserver = DistributedNotificationCenter.default().addObserver(
                forName: NSNotification.Name("com.apple.accessibility.api"), object: nil, queue: .main) { [weak self] _ in
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                    guard let self, self.shortcut == shortcut else { return }
                    if Accessibility.trusted && self.refs[Self.fallbackID] != nil { self.install(shortcut) }
                }
            }
        }
    }

    func uninstall() {
        for (_, ref) in refs { UnregisterEventHotKey(ref) }
        refs = [:]
        monitors.forEach(NSEvent.removeMonitor)
        monitors = []
        if let axObserver { DistributedNotificationCenter.default().removeObserver(axObserver) }
        axObserver = nil
        modifierDown = false
    }

    /// Esc and ⌘Y as global hot keys, only while voice is on screen.
    func setPanelKeys(_ active: Bool) {
        setKey(Self.escapeID, UInt32(kVK_Escape), 0, active)
        setKey(Self.historyID, UInt32(kVK_ANSI_Y), UInt32(cmdKey), active)
    }

    private func setKey(_ id: UInt32, _ code: UInt32, _ mods: UInt32, _ active: Bool) {
        if active, refs[id] == nil {
            installHandler()
            register(id, code, mods)
        } else if !active, let ref = refs[id] {
            UnregisterEventHotKey(ref)
            refs[id] = nil
        }
    }

    private func register(_ id: UInt32, _ code: UInt32, _ mods: UInt32) {
        var ref: EventHotKeyRef?
        let status = RegisterEventHotKey(code, mods, EventHotKeyID(signature: Self.signature, id: id), GetApplicationEventTarget(), 0, &ref)
        if status == noErr, let ref { refs[id] = ref }
    }

    private func installHandler() {
        guard handler == nil else { return }
        var types = [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
                     EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased))]
        let me = Unmanaged.passUnretained(self).toOpaque()
        InstallEventHandler(GetApplicationEventTarget(), { _, event, user in
            guard let event, let user else { return OSStatus(eventNotHandledErr) }
            var id = EventHotKeyID()
            let got = GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                                        MemoryLayout<EventHotKeyID>.size, nil, &id)
            guard got == noErr, id.signature == HotKeyCenter.signature else { return OSStatus(eventNotHandledErr) }
            let center = Unmanaged<HotKeyCenter>.fromOpaque(user).takeUnretainedValue()
            let pressed = GetEventKind(event) == UInt32(kEventHotKeyPressed)
            DispatchQueue.main.async { center.hotKey(id.id, pressed: pressed) }
            return noErr
        }, types.count, &types, me, &handler)
    }

    private func hotKey(_ id: UInt32, pressed: Bool) {
        switch id {
        case Self.escapeID: if pressed { onEscape?() }
        case Self.historyID: if pressed { onHistory?() }
        default: pressed ? onDown?() : onUp?()
        }
    }

    private func installModifier(_ key: ModifierKey) {
        let flags: (NSEvent) -> Void = { [weak self] event in
            guard let self, event.keyCode == key.keyCode else { return }
            let down = event.modifierFlags.rawValue & key.deviceMask != 0
            if down == self.modifierDown { return }
            // Right Option with another modifier already held is a chord for some other app, not the voice key.
            let others = event.modifierFlags.intersection([.command, .control, .shift, .option, .function])
                .subtracting(Self.flag(for: key))
            if down && !others.isEmpty { return }
            self.modifierDown = down
            down ? self.onDown?() : self.onUp?()
        }
        let keys: (NSEvent) -> Void = { [weak self] _ in
            guard let self, self.modifierDown else { return }
            self.onOtherKey?()
        }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: .flagsChanged, handler: flags) { monitors.append(m) }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: .keyDown, handler: keys) { monitors.append(m) }
        if let m = NSEvent.addLocalMonitorForEvents(matching: .flagsChanged, handler: { flags($0); return $0 }) { monitors.append(m) }
        if let m = NSEvent.addLocalMonitorForEvents(matching: .keyDown, handler: { keys($0); return $0 }) { monitors.append(m) }
    }

    private static func flag(for key: ModifierKey) -> NSEvent.ModifierFlags {
        switch key {
        case .rightOption: return .option
        case .rightCommand: return .command
        case .rightControl: return .control
        case .rightShift: return .shift
        }
    }
}
