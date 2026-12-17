// The floating window for the voice panel (D-187): a borderless, non-activating panel near the top center of the
// screen with the pointer. It never takes focus from the app you're in; clicking into a card's text field makes it key
// without activating Project Board.
import AppKit
import SwiftUI

final class VoicePanelWindow: NSPanel {
    var activity: (() -> Void)?
    override func sendEvent(_ event: NSEvent) {
        super.sendEvent(event)
        switch event.type {
        case .mouseMoved, .leftMouseDown, .rightMouseDown, .keyDown, .scrollWheel, .leftMouseDragged:
            activity?()
        default: break
        }
    }
    override func resignKey() {
        super.resignKey()
        activity?()
    }
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

@MainActor
final class PanelController {
    let model: VoiceModel
    private(set) var panel: VoicePanelWindow?
    private var hosting: NSHostingView<VoicePanelView>?
    private var height: CGFloat = 200
    private var top: CGFloat = 0

    init(model: VoiceModel) {
        self.model = model
        model.onHeight = { [weak self] h in self?.resize(h) }
    }

    var isVisible: Bool { panel?.isVisible ?? false }
    var editing: Bool { panel?.isKeyWindow == true && panel?.firstResponder is NSTextView }
    var windowNumber: Int { panel?.windowNumber ?? 0 }

    private func make() -> VoicePanelWindow {
        let panel = VoicePanelWindow(contentRect: NSRect(x: 0, y: 0, width: PanelMetrics.width + PanelMetrics.margin * 2, height: height),
                                     styleMask: [.borderless, .nonactivatingPanel, .fullSizeContentView], backing: .buffered, defer: false)
        panel.isFloatingPanel = true
        panel.acceptsMouseMovedEvents = true
        // Script playback drives activity explicitly, independent of the operator's pointer.
        if !Config.voiceScripted { panel.activity = { [weak self] in self?.model.actions?.activity() } }
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.isMovableByWindowBackground = true
        panel.isReleasedWhenClosed = false
        panel.animationBehavior = .none
        panel.title = "Project Board Voice"
        panel.setAccessibilityLabel("Project Board voice")
        let host = NSHostingView(rootView: VoicePanelView(model: model))
        host.wantsLayer = true
        host.layer?.backgroundColor = .clear
        panel.contentView = host
        hosting = host
        return panel
    }

    func show() {
        let panel = self.panel ?? make()
        self.panel = panel
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens[0]
        let visible = screen.visibleFrame
        let width = PanelMetrics.width + PanelMetrics.margin * 2
        top = visible.maxY - 12 + PanelMetrics.margin
        panel.setFrame(NSRect(x: visible.midX - width / 2, y: top - height, width: width, height: height), display: false)
        if !panel.isVisible || panel.alphaValue == 0 {
            panel.alphaValue = 0
            panel.orderFrontRegardless()
            NSAnimationContext.runAnimationGroup { ctx in
                ctx.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0.12 : 0.2
                panel.animator().alphaValue = 1
            }
        }
    }

    func hide(alreadyFaded: Bool = false) {
        guard let panel, panel.isVisible else { return }
        if alreadyFaded { panel.orderOut(nil); return }
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = 0.12
            panel.animator().alphaValue = 0
        }, completionHandler: {
            Task { @MainActor in
                if self.model.phase == .hidden { panel.orderOut(nil) }
            }
        })
    }

    /// Keeps the top edge where it is while the content grows or shrinks.
    private func resize(_ newHeight: CGFloat) {
        guard newHeight > 0, abs(newHeight - height) > 0.5 else { return }
        height = newHeight
        guard let panel else { return }
        var frame = panel.frame
        if top == 0 { top = frame.maxY }
        frame.origin.y = top - newHeight
        frame.size.height = newHeight
        panel.setFrame(frame, display: true)
    }

    func makeKey() {
        panel?.makeKey()
    }

    static func announce(_ text: String) {
        NSAccessibility.post(element: NSApp as Any, notification: .announcementRequested,
                             userInfo: [.announcement: text, .priority: NSAccessibilityPriorityLevel.high.rawValue])
    }
}
