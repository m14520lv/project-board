// Liquid Glass for the voice panel (D-187): the system's own glass on macOS 26 (glassEffect, GlassEffectContainer,
// glassEffectID so the transcript morphs into the cards), a material before that, and a solid surface when Reduce
// Transparency is on. Built with an older SDK, the macOS 26 branch compiles out and the material is used.
import SwiftUI

enum PanelMetrics {
    static let width: CGFloat = 540
    /// Room around the glass for its shadow and the listening glow.
    static let margin: CGFloat = 28
    static let outerRadius: CGFloat = 26
    static let cardRadius: CGFloat = 22
    static let padding: CGFloat = 14
    /// Concentric: an inner shape's radius is its parent's minus the padding between them.
    static var innerRadius: CGFloat { cardRadius - padding }
}

struct GlassGroup<Content: View>: View {
    var spacing: CGFloat
    @ViewBuilder var content: Content

    var body: some View {
        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { content }
        } else {
            content
        }
        #else
        content
        #endif
    }
}

struct PanelSurface: ViewModifier {
    /// Scripted review shots where the window server can't be captured: the Reduce Transparency surface.
    static var forceSolid = false
    var radius: CGFloat
    var id: String
    var namespace: Namespace.ID
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        if reduceTransparency || Self.forceSolid {
            content
                .background(shape.fill(Color(nsColor: .windowBackgroundColor)))
                .overlay(shape.strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))
                .shadow(color: .black.opacity(scheme == .dark ? 0.5 : 0.16), radius: 18, y: 8)
        } else {
            glass(content, shape)
        }
    }

    @ViewBuilder
    private func glass(_ content: Content, _ shape: RoundedRectangle) -> some View {
        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            content
                .glassEffect(.regular, in: shape)
                .glassEffectID(id, in: namespace)
        } else {
            material(content, shape)
        }
        #else
        material(content, shape)
        #endif
    }

    private func material(_ content: Content, _ shape: RoundedRectangle) -> some View {
        content
            .background(.regularMaterial, in: shape)
            .overlay(shape.strokeBorder(Color.white.opacity(scheme == .dark ? 0.12 : 0.5), lineWidth: 0.5))
            .shadow(color: .black.opacity(scheme == .dark ? 0.45 : 0.14), radius: 18, y: 8)
    }
}

extension View {
    func panelSurface(radius: CGFloat, id: String, in namespace: Namespace.ID) -> some View {
        modifier(PanelSurface(radius: radius, id: id, namespace: namespace))
    }
}

/// Words that wrap like text but stay separate views, so each one can animate on its own.
struct FlowLayout: Layout {
    var spacing: CGFloat = 4
    var lineSpacing: CGFloat = 2

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0 && x + size.width > width {
                y += line + lineSpacing
                x = 0
                line = 0
            }
            x += size.width + spacing
            widest = max(widest, x - spacing)
            line = max(line, size.height)
        }
        return CGSize(width: proposal.width ?? widest, height: y + line)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX && x + size.width > bounds.maxX {
                y += line + lineSpacing
                x = bounds.minX
                line = 0
            }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            line = max(line, size.height)
        }
    }
}

enum Motion {
    /// New and changed words, cards arriving: a spring of about 0.35 s with 0.85 damping.
    static let spring = Animation.spring(response: 0.35, dampingFraction: 0.85)
    static let fade = Animation.easeOut(duration: 0.12)

    static func pick(_ reduce: Bool) -> Animation { reduce ? fade : spring }
}

/// The card's main action. Drawn here rather than with `.borderedProminent`, which AppKit grays out in a window that
/// isn't key, and this panel is never key until it's clicked: Send has to read as the main action at a glance.
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Color.white)
            .padding(.horizontal, 14)
            .frame(height: 28)
            .background(Capsule().fill(Color.accentColor))
            .opacity(enabled ? (configuration.isPressed ? 0.8 : 1) : 0.4)
            .contentShape(Capsule())
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Color.primary)
            .padding(.horizontal, 14)
            .frame(height: 28)
            .background(Capsule().fill(Color.primary.opacity(configuration.isPressed ? 0.14 : 0.08)))
            .opacity(enabled ? 1 : 0.4)
            .contentShape(Capsule())
    }
}
