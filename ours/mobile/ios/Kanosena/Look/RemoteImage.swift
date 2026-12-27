import AVFoundation
import ImageIO
import SwiftUI

/// Pictures from the web, made small enough for the screen and remembered.
@MainActor
final class Pictures {
    static let shared = Pictures()
    private let seen = NSCache<NSString, UIImage>()
    private let session: URLSession = {
        let settings = URLSessionConfiguration.default
        settings.httpCookieAcceptPolicy = .never
        settings.httpShouldSetCookies = false
        settings.urlCache = URLCache(memoryCapacity: 16 << 20, diskCapacity: 200 << 20)
        settings.requestCachePolicy = .returnCacheDataElseLoad
        return URLSession(configuration: settings)
    }()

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
        } else {
            let data: Data
            if url.isFileURL { data = try Data(contentsOf: url) } else {
                let (found, response) = try await session.data(from: url)
                guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Problem.unavailable }
                data = found
            }
            guard let small = await Self.small(data, size) else { throw Problem.unreadable }
            image = small
        }
        seen.setObject(image, forKey: key(url, size))
        return image
    }

    private nonisolated static func small(_ data: Data, _ size: CGFloat) async -> UIImage? {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: size] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return nil }
        return UIImage(cgImage: image)
    }
}

struct RemoteImage<Missing: View>: View {
    let url: URL?
    var size: CGFloat = 1200
    var mode: ContentMode = .fill
    @ViewBuilder let missing: (_ failed: Bool) -> Missing
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        Group {
            if let image = image ?? url.flatMap({ Pictures.shared.ready($0, size: size) }) {
                Image(uiImage: image).resizable().aspectRatio(contentMode: mode)
            } else { missing(failed || url == nil) }
        }
        .task(id: url) {
            guard let url else { return }
            failed = false
            do { image = try await Pictures.shared.load(url, size: size) } catch { failed = !Task.isCancelled }
        }
    }
}

/// A channel's picture with its kind in the corner, or just its kind.
struct ChannelBadge: View {
    @Environment(AppModel.self) private var model
    let kind: String
    var picture: String?
    var size: CGFloat = 32

    var body: some View {
        if let url = pictureURL {
            RemoteImage(url: url, size: size * 3) { _ in Circle().fill(.line) }
                .frame(width: size, height: size).clipShape(.circle)
                .overlay(alignment: .bottomTrailing) { mark(size * 0.5).offset(x: size * 0.1, y: size * 0.1) }
                .accessibilityHidden(true)
        } else {
            mark(size).accessibilityHidden(true)
        }
    }

    private var pictureURL: URL? {
        guard let picture, !picture.isEmpty, !picture.hasSuffix("/no-picture.jpg") else { return nil }
        return AppModel.address(of: picture)
    }

    private func mark(_ side: CGFloat) -> some View {
        RemoteImage(url: AppModel.website.appending(path: "icons/platforms/\(kind).png"), size: side * 3, mode: .fit) { failed in
            Circle().fill(.violetSoft).overlay {
                if failed { Text(model.kindTitle(kind).prefix(1)).font(.system(size: side * 0.5, weight: .bold)).foregroundStyle(.violetText) }
            }
        }
        .frame(width: side, height: side)
        .clipShape(.rect(cornerRadius: side * 0.28))
    }
}
