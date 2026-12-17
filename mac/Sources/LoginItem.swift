// Open at login and the menu bar (D-187). Open at login is SMAppService.mainApp (macOS 13+). A login launch starts
// quietly: the menu bar icon only, no window, no Dock icon, and the board isn't loaded until something needs it.
// Closing the board window keeps the app running in the menu bar; Quit quits.
import AppKit
import ServiceManagement

enum LoginItem {
    static var status: SMAppService.Status { SMAppService.mainApp.status }
    static var isEnabled: Bool { status == .enabled }
    static var needsApproval: Bool { status == .requiresApproval }

    static func set(_ on: Bool) throws {
        if on {
            if status != .enabled { try SMAppService.mainApp.register() }
        } else if status == .enabled || status == .requiresApproval {
            try SMAppService.mainApp.unregister()
        }
    }

    static func openSettings() { SMAppService.openSystemSettingsLoginItems() }

    /// True when macOS opened the app at login (the open event's "launched as login item" flag).
    static var launchedAtLogin: Bool {
        guard let event = NSAppleEventManager.shared().currentAppleEvent, event.eventID == kAEOpenApplication else { return false }
        return event.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    }
}

/// The menu bar icon and its menu.
final class StatusMenu: NSObject, NSMenuDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let menu = NSMenu()
    var startVoice: () -> Void = {}
    var openBoard: () -> Void = {}
    var openSettings: () -> Void = {}
    var shortcutTitle: () -> String = { "" }

    override init() {
        super.init()
        setRecording(false)
        item.button?.setAccessibilityLabel("Project Board")
        menu.delegate = self
        item.menu = menu
    }

    var titles: [String] { menu.items.filter { !$0.isSeparatorItem }.map(\.title) }

    func setRecording(_ on: Bool) {
        let image = NSImage(systemSymbolName: on ? "mic.fill" : "mic", accessibilityDescription: on ? "Project Board, listening" : "Project Board")
        image?.isTemplate = true
        item.button?.image = image
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let start = NSMenuItem(title: "Start Voice", action: #selector(start), keyEquivalent: "")
        if #available(macOS 14.4, *) { start.subtitle = shortcutTitle() } else { start.toolTip = shortcutTitle() }
        let login = NSMenuItem(title: "Open at Login", action: #selector(toggleLogin), keyEquivalent: "")
        login.state = LoginItem.isEnabled ? .on : (LoginItem.needsApproval ? .mixed : .off)
        if LoginItem.needsApproval { login.toolTip = "Waiting for approval in System Settings → General → Login Items" }
        for i in [start, NSMenuItem(title: "Open Board", action: #selector(board), keyEquivalent: ""),
                  NSMenuItem(title: "Voice Settings…", action: #selector(settings), keyEquivalent: ""), .separator(), login, .separator(),
                  NSMenuItem(title: "Quit Project Board", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")]
        {
            if i.action != #selector(NSApplication.terminate(_:)) { i.target = self }
            menu.addItem(i)
        }
    }

    /// Fills the menu without opening it (the smoke test reads its titles).
    func build() { menuNeedsUpdate(menu) }

    @objc private func start() { startVoice() }
    @objc private func board() { openBoard() }
    @objc private func settings() { openSettings() }

    @objc private func toggleLogin() {
        do {
            try LoginItem.set(!LoginItem.isEnabled)
            if LoginItem.needsApproval { LoginItem.openSettings() }
        } catch {
            LoginItem.openSettings()
        }
    }
}
