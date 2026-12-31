import AVFoundation
import CoreTransferable
import ImageIO
import UniformTypeIdentifiers

/// A photo or video as the phone hands it over, copied to our own folder.
struct PickedFile: Transferable, Sendable {
    let url: URL
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { try copy($0.file) }
        FileRepresentation(importedContentType: .image) { try copy($0.file) }
    }
    private static func copy(_ file: URL) throws -> PickedFile {
        let new = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).\(file.pathExtension)")
        try FileManager.default.copyItem(at: file, to: new)
        return PickedFile(url: new)
    }
}

/// Turns what a phone takes into what the server accepts: JPEG, PNG or GIF,
/// and H.264 in an MP4. Where it was taken is left out.
enum MediaFile {
    /// What every channel takes, as on the website: some refuse more than 4 MB,
    /// or more than 1080 across.
    static let most = (width: 1080, height: 1920)
    private static let heaviestPNG = 3_500_000

    /// How long the longest side may be, for a picture that is `width` across
    /// once it is the right way up. Never longer than it was.
    static func longestSide(width: Int, height: Int) -> Int {
        let scale = min(1, Double(most.width) / Double(width), Double(most.height) / Double(height))
        return max(1, Int(Double(max(width, height)) * scale + 0.001))
    }

    static func isVideo(_ file: URL) -> Bool { UTType(filenameExtension: file.pathExtension)?.conforms(to: .audiovisualContent) ?? false }

    /// Returns the new file's name in `folder`. `still` is for where nothing may move: a GIF becomes a JPEG too.
    static func prepare(_ source: URL, in folder: URL, still: Bool = false, progress: @escaping @Sendable (Double) -> Void = { _ in }) async throws -> String {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let name = UUID().uuidString.lowercased()
        if isVideo(source) {
            let file = folder.appending(path: name + ".mp4")
            do { try await video(source, to: file, progress: progress) } catch {
                try? FileManager.default.removeItem(at: file)
                throw error
            }
            return name + ".mp4"
        }
        return try photo(source, in: folder, name: name, still: still)
    }

    private static func photo(_ source: URL, in folder: URL, name: String, still: Bool) throws -> String {
        guard let image = CGImageSourceCreateWithURL(source as CFURL, nil), let type = CGImageSourceGetType(image) as String? else { throw Problem.unreadable }
        // a moving GIF would lose its movement, and holds no place
        if !still, type == UTType.gif.identifier, CGImageSourceGetCount(image) > 1 {
            try FileManager.default.copyItem(at: source, to: folder.appending(path: name + ".gif"))
            return name + ".gif"
        }
        guard let about = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
              let across = about[kCGImagePropertyPixelWidth] as? Int, let down = about[kCGImagePropertyPixelHeight] as? Int, across > 0, down > 0
        else { throw Problem.unreadable }
        let isTurned = (about[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
        let longest = longestSide(width: isTurned ? down : across, height: isTurned ? across : down)
        // drawing it again turns it the right way up and drops everything written beside it
        let size = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: longest] as CFDictionary
        guard let drawn = CGImageSourceCreateThumbnailAtIndex(image, 0, size) else { throw Problem.unreadable }
        if type == UTType.png.identifier {
            let file = folder.appending(path: name + ".png")
            try write(drawn, as: .png, to: file)
            if try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0 <= heaviestPNG { return name + ".png" }
            try FileManager.default.removeItem(at: file)
        }
        try write(onWhite(drawn), as: .jpeg, to: folder.appending(path: name + ".jpg"))
        return name + ".jpg"
    }

    private static func write(_ picture: CGImage, as type: UTType, to url: URL) throws {
        // in memory first, so that a full phone can be told from a bad photo
        let data = NSMutableData()
        guard let file = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { throw Problem.unreadable }
        CGImageDestinationAddImage(file, picture, [kCGImageDestinationLossyCompressionQuality: 0.9, kCGImageDestinationOptimizeColorForSharing: true] as CFDictionary)
        guard CGImageDestinationFinalize(file) else { throw Problem.unreadable }
        try (data as Data).write(to: url, options: .atomic)
    }

    /// See-through parts would turn black in a JPEG.
    private static func onWhite(_ picture: CGImage) throws -> CGImage {
        if [.none, .noneSkipFirst, .noneSkipLast].contains(picture.alphaInfo) { return picture }
        let whole = CGRect(x: 0, y: 0, width: picture.width, height: picture.height)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let paper = CGContext(data: nil, width: picture.width, height: picture.height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { throw Problem.unreadable }
        paper.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        paper.fill(whole)
        paper.draw(picture, in: whole)
        guard let flat = paper.makeImage() else { throw Problem.unreadable }
        return flat
    }

    private static func video(_ source: URL, to file: URL, progress: @escaping @Sendable (Double) -> Void) async throws {
        let asset = AVURLAsset(url: source)
        guard try await !asset.loadTracks(withMediaType: .video).isEmpty,
              let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPreset1920x1080) else { throw Problem.unreadable }
        export.metadata = []
        export.metadataItemFilter = .forSharing()
        export.shouldOptimizeForNetworkUse = true
        let states = export.states(updateInterval: 0.3)
        let watch = Task {
            for await state in states {
                if case .exporting(let done) = state { progress(done.fractionCompleted) }
            }
        }
        defer { watch.cancel() }
        do { try await export.export(to: file, as: .mp4) } catch is CancellationError { throw CancellationError() } catch {
            throw (error as? AVError)?.code == .diskFull || Problem(error) == .full ? Problem.full : Problem.unreadable
        }
    }
}

extension API {
    private struct Uploaded: Decodable { let id: String, path: String }

    /// Sends one file from the phone, saying how far it has got.
    func upload(_ file: URL, progress: @escaping @Sendable (Double) -> Void = { _ in }) async throws -> PostMedia {
        let line = "kanosena-\(UUID().uuidString)"
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        // the whole request is written to disk first, so that a long video never sits in memory
        let whole = URL.temporaryDirectory.appending(path: line)
        defer { try? FileManager.default.removeItem(at: whole) }
        try Self.form(file, type: type, line: line, to: whole)
        try await confirmed()
        var request = request("POST", "media/upload-simple")
        request.timeoutInterval = 120
        request.setValue("multipart/form-data; boundary=\(line)", forHTTPHeaderField: "content-type")
        let answer = try checked(await carrier.upload(whole, with: request, progress: progress))
        let saved: Uploaded = try Self.read(answer.data)
        return PostMedia(id: saved.id, path: saved.path)
    }

    private static func form(_ file: URL, type: String, line: String, to whole: URL) throws {
        FileManager.default.createFile(atPath: whole.path(percentEncoded: false), contents: nil)
        let output = try FileHandle(forWritingTo: whole), input = try FileHandle(forReadingFrom: file)
        defer { try? output.close(); try? input.close() }
        let head = "--\(line)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(file.lastPathComponent)\"\r\nContent-Type: \(type)\r\n\r\n"
        try output.write(contentsOf: Data(head.utf8))
        while let piece = try input.read(upToCount: 1 << 20), !piece.isEmpty { try output.write(contentsOf: piece) }
        try output.write(contentsOf: Data("\r\n--\(line)--\r\n".utf8))
    }

    /// Longer than other calls: each channel is saved after the one before.
    func save(_ body: Data) async throws -> Answer {
        do { try await confirmed() } catch { throw Unsent(why: error) }
        var request = request("POST", "posts")
        request.httpBody = body
        request.timeoutInterval = 90
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        return try await carrier.carry(request)
    }
}
