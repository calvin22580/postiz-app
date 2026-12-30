import AVFoundation
import ImageIO
import SwiftUI

/// Pictures from the web, made small enough for the screen and remembered.
@MainActor
final class Pictures {
    static let shared = Pictures()
    /// About twenty as wide as the screen. The others come back from the phone's own storage.
    private let seen: NSCache<NSString, UIImage> = {
        let seen = NSCache<NSString, UIImage>()
        seen.totalCostLimit = 96 << 20
        return seen
    }()
    private let session: URLSession = {
        let settings = URLSessionConfiguration.default
        settings.httpCookieAcceptPolicy = .never
        settings.httpShouldSetCookies = false
        settings.urlCache = URLCache(memoryCapacity: 16 << 20, diskCapacity: 200 << 20)
        settings.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: settings)
    }()

    /// Whoever signs in next sees nothing of whoever left.
    func forget() {
        seen.removeAllObjects()
        session.configuration.urlCache?.removeAllCachedResponses()
    }

    private func key(_ url: URL, _ size: CGFloat) -> NSString { "\(Int(size)) \(url.absoluteString)" as NSString }
    func ready(_ url: URL, size: CGFloat) -> UIImage? { seen.object(forKey: key(url, size)) }

    func load(_ url: URL, size: CGFloat) async throws -> UIImage {
        if let image = ready(url, size: size) { return image }
        let image: UIImage
        if MediaFile.isVideo(url) {
            let maker = AVAssetImageGenerator(asset: AVURLAsset(url: url))
            maker.appliesPreferredTrackTransform = true
            maker.maximumSize = CGSize(width: size, height: size)
            image = UIImage(cgImage: try await maker.image(at: .zero).image)
        } else if url.isFileURL {
            guard let small = await Self.small(url, size) else { throw Problem.unreadable }
            image = small
        } else {
            let (data, response) = try await session.data(from: url)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Problem.unavailable }
            guard let small = await Self.small(data, size) else { throw Problem.unreadable }
            image = small
        }
        seen.setObject(image, forKey: key(url, size), cost: image.cgImage.map { $0.bytesPerRow * $0.height } ?? 0)
        return image
    }

    /// Straight from the file, so that the whole of it is never in memory.
    @concurrent private nonisolated static func small(_ file: URL, _ size: CGFloat) async -> UIImage? {
        CGImageSourceCreateWithURL(file as CFURL, nil).flatMap { small($0, size) }
    }

    @concurrent private nonisolated static func small(_ data: Data, _ size: CGFloat) async -> UIImage? {
        CGImageSourceCreateWithData(data as CFData, nil).flatMap { small($0, size) }
    }

    private nonisolated static func small(_ source: CGImageSource, _ size: CGFloat) -> UIImage? {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: size] as CFDictionary
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options).map { UIImage(cgImage: $0) }
    }
}

struct RemoteImage<Missing: View>: View {
    let url: URL?
    var size: CGFloat = 1200
    var mode: ContentMode = .fill
    /// Whether it came, once that is known.
    var done: (Bool) -> Void = { _ in }
    @ViewBuilder let missing: (_ failed: Bool) -> Missing
    /// Never a picture from the address before.
    @State private var got: (url: URL, image: UIImage?)?

    var body: some View {
        Group {
            if let image = found {
                Image(uiImage: image).resizable().aspectRatio(contentMode: mode)
            } else { missing(url == nil || got?.url == url) }
        }
        .task(id: url) {
            guard let url else { return }
            let image = try? await Pictures.shared.load(url, size: size)
            if Task.isCancelled { return }
            got = (url, image)
            done(image != nil)
        }
        // a long list keeps its rows, but not their pictures
        .onDisappear { got = nil }
    }

    private var found: UIImage? {
        guard let url else { return nil }
        if let got, got.url == url, let image = got.image { return image }
        return Pictures.shared.ready(url, size: size)
    }
}

/// The mark of a kind of channel, or its first letter while there is none.
struct KindMark: View {
    let kind: String
    let name: String
    var size: CGFloat = 32

    var body: some View {
        RemoteImage(url: Site.website.appending(path: "icons/platforms/\(kind).png"), size: size * 3, mode: .fit) { failed in
            Circle().fill(.violetSoft).overlay {
                if failed { Text(name.prefix(1)).font(.system(size: size * 0.5, weight: .bold)).foregroundStyle(.violetText) }
            }
        }
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: size * 0.28))
        .accessibilityHidden(true)
    }
}
