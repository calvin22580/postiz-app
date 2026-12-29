import SwiftUI

/// Every photo of a post, fitted and never cut: a face or a number plate can
/// be right at the edge.
struct WholePhotos: View {
    let photos: [PostMedia]
    /// Those that were really shown.
    var seen: Binding<Set<String>> = .constant([])
    let look: (PostMedia) -> Void
    @State private var failed: Set<String> = []
    @State private var tries: [String: Int] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(photos.enumerated()), id: \.element.id) { place, photo in
                if failed.contains(photo.id) {
                    VStack(spacing: 4) {
                        Text("Photo \(place + 1) of \(photos.count) didn’t load.").font(.ui(.footnote)).foregroundStyle(.muted)
                        Button("Try again") {
                            failed.remove(photo.id)
                            tries[photo.id, default: 0] += 1
                        }
                        .buttonStyle(.words)
                    }
                    .frame(maxWidth: .infinity, minHeight: 180).background(.line, in: .rect(cornerRadius: Look.small))
                } else {
                    Button { look(photo) } label: {
                        RemoteImage(url: Site.address(of: photo.path), mode: .fit, done: { came in if came { seen.wrappedValue.insert(photo.id) } else { failed.insert(photo.id) } }) { _ in
                            Rectangle().fill(.line).frame(height: 180).overlay { ProgressView() }
                        }
                        .id(tries[photo.id] ?? 0)
                        .frame(maxHeight: 360).clipShape(.rect(cornerRadius: Look.small))
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Photo \(place + 1) of \(photos.count)")
                    .accessibilityHint("Shows it larger")
                }
            }
        }
    }
}

/// One photo on the whole screen. Pinching makes it larger still.
struct WholePhoto: View {
    let photo: PostMedia
    @Environment(\.dismiss) private var dismiss
    @State private var size = 1.0
    @GestureState private var pinch = 1.0

    var body: some View {
        GeometryReader { space in
            let scale = min(max(size * pinch, 1), 5)
            ScrollView([.horizontal, .vertical]) {
                RemoteImage(url: Site.address(of: photo.path), size: 2400, mode: .fit) { failed in
                    if failed { Text("This photo didn’t load.").font(.ui()).foregroundStyle(.white) } else { ProgressView().tint(.white) }
                }
                .frame(width: space.size.width * scale, height: space.size.height * scale)
            }
            .scrollBounceBehavior(.basedOnSize, axes: [.horizontal, .vertical])
            .gesture(MagnifyGesture().updating($pinch) { value, now, _ in now = value.magnification }.onEnded { size = min(max(size * $0.magnification, 1), 5) })
            .onTapGesture(count: 2) { size = size > 1 ? 1 : 2.5 }
            .accessibilityElement()
            .accessibilityLabel("Photo")
            .accessibilityZoomAction { size = min(max(size * ($0.direction == .zoomIn ? 1.5 : 1 / 1.5), 1), 5) }
        }
        .background(.black)
        .overlay(alignment: .topTrailing) {
            Button { dismiss() } label: {
                Image(systemName: "xmark").font(.system(size: 17, weight: .bold)).foregroundStyle(.white)
                    .frame(width: 48, height: 48).background(.black.opacity(0.6), in: .circle).contentShape(.circle)
            }
            .accessibilityLabel("Close").padding(12)
        }
    }
}
