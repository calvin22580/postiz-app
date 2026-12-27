import SwiftUI

/// Every photo of a post, fitted and never cut: a face or a number plate can
/// be right at the edge.
struct WholePhotos: View {
    let photos: [PostMedia]
    let look: (PostMedia) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(photos.enumerated()), id: \.element.id) { place, photo in
                Button { look(photo) } label: {
                    RemoteImage(url: Site.address(of: photo.path), mode: .fit) { failed in
                        Rectangle().fill(.line).frame(height: 180).overlay {
                            if failed { Text("This photo didn’t load.").font(.ui(.footnote)).foregroundStyle(.muted) } else { ProgressView() }
                        }
                    }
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
            Button("Close", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly).font(.system(size: 17, weight: .bold)).foregroundStyle(.white)
                .frame(width: 48, height: 48).background(.black.opacity(0.6), in: .circle).padding(12)
        }
    }
}
