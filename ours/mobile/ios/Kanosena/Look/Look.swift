import SwiftUI

/// Story Mode, the calm version (ours/design-language/tokens.css). The
/// colours are in Assets.xcassets, each with its dark value.
enum Look {
    static let corner: CGFloat = 22
    static let small: CGFloat = 12
    static let gap: CGFloat = 12
    static let edge: CGFloat = 16
}

extension Font {
    enum Weight2 { case regular, medium, semibold, bold }

    /// Instrument Sans, growing with the phone's text size.
    static func ui(_ style: TextStyle = .body, _ weight: Weight2 = .regular) -> Font {
        let name = switch weight {
        case .regular: "InstrumentSans-Regular"
        case .medium: "InstrumentSans-Regular_Medium"
        case .semibold: "InstrumentSans-Regular_SemiBold"
        case .bold: "InstrumentSans-Regular_Bold"
        }
        let size: CGFloat = switch style {
        case .largeTitle: 32
        case .title: 26
        case .title2: 21
        case .title3: 19
        case .callout: 16
        case .subheadline: 15
        case .footnote: 13
        case .caption, .caption2: 12
        default: 17
        }
        return .custom(name, size: size, relativeTo: style)
    }

    /// Dela Gothic One, for the few large headings.
    static func display(_ size: CGFloat = 28) -> Font { .custom("DelaGothicOne-Regular", size: size, relativeTo: .title) }
}

/// A white card with a hairline.
struct Card: ViewModifier {
    var padding: CGFloat = Look.edge
    var fill: Color = .card
    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(fill, in: .rect(cornerRadius: Look.corner))
            .overlay { RoundedRectangle(cornerRadius: Look.corner).strokeBorder(.line) }
    }
}

extension View {
    func card(padding: CGFloat = Look.edge, fill: Color = .card) -> some View { modifier(Card(padding: padding, fill: fill)) }
}

/// The one main action on a screen.
struct MainButton: ButtonStyle {
    var busy = false
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(.body, .semibold))
            .multilineTextAlignment(.center)
            .opacity(busy ? 0 : 1)
            .overlay { if busy { ProgressView().tint(.white) } }
            .padding(.vertical, 14).padding(.horizontal, 20)
            .frame(maxWidth: .infinity, minHeight: 50)
            .foregroundStyle(.white)
            .background(.violet, in: .capsule)
            .opacity(isEnabled || busy ? configuration.isPressed ? 0.8 : 1 : 0.4)
            .contentShape(.capsule)
    }
}

/// Everything beside the main action.
struct QuietButton: ButtonStyle {
    var wide = false
    var tint: Color = .violetText
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(.callout, .semibold))
            .multilineTextAlignment(.center)
            .padding(.vertical, 10).padding(.horizontal, 16)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 44)
            .foregroundStyle(tint)
            .background(.violetSoft, in: .capsule)
            .opacity(isEnabled ? configuration.isPressed ? 0.7 : 1 : 0.4)
            .contentShape(.capsule)
    }
}

/// Words that can be pressed, in a sentence's place.
struct TextButton: ButtonStyle {
    var tint: Color = .violetText
    @Environment(\.isEnabled) private var isEnabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.ui(.callout, .semibold))
            .foregroundStyle(tint)
            .frame(minWidth: 44, minHeight: 44)
            .opacity(isEnabled ? configuration.isPressed ? 0.6 : 1 : 0.4)
            .contentShape(.rect)
    }
}

extension ButtonStyle where Self == TextButton {
    static var words: TextButton { TextButton() }
    static func words(_ tint: Color) -> TextButton { TextButton(tint: tint) }
}
extension ButtonStyle where Self == MainButton {
    static var main: MainButton { MainButton() }
    static func main(busy: Bool) -> MainButton { MainButton(busy: busy) }
}
extension ButtonStyle where Self == QuietButton {
    static var quiet: QuietButton { QuietButton() }
    static func quiet(wide: Bool = false, tint: Color = .violetText) -> QuietButton { QuietButton(wide: wide, tint: tint) }
}

/// Said wherever a practice post is shown.
struct PracticeLabel: View {
    var body: some View {
        Text("Test channel, not a real post")
            .font(.ui(.footnote, .medium))
            .padding(.horizontal, 10).padding(.vertical, 4)
            .foregroundStyle(.onButter)
            .background(.butter, in: .rect(cornerRadius: 14))
    }
}
