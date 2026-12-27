import AVFoundation
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers
@testable import Kanosena

struct MediaTests {
    private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)

    /// A small photo in the temporary folder.
    static func photo() throws -> URL {
        let url = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).jpg")
        let file = try #require(CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(file, try MediaTests().picture(60, 40), nil)
        #expect(CGImageDestinationFinalize(file))
        return url
    }

    private func picture(_ width: Int, _ height: Int) throws -> CGImage {
        let context = try #require(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.displayP3)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(red: 0.8, green: 0.4, blue: 0.1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        return try #require(context.makeImage())
    }

    @Test func aPhotoBecomesAJPEGTheRightWayUpWithoutItsPlace() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let heic = folder.appending(path: "in.heic")
        let file = try #require(CGImageDestinationCreateWithURL(heic as CFURL, UTType.heic.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(file, try picture(5000, 3000), [
            kCGImagePropertyOrientation: 6,
            kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 51.5, kCGImagePropertyGPSLatitudeRef: "N", kCGImagePropertyGPSLongitude: 0.1, kCGImagePropertyGPSLongitudeRef: "W"],
        ] as CFDictionary)
        #expect(CGImageDestinationFinalize(file))
        let before = try #require(CGImageSourceCreateWithURL(heic as CFURL, nil).flatMap { CGImageSourceCopyPropertiesAtIndex($0, 0, nil) as? [CFString: Any] })
        #expect(before[kCGImagePropertyGPSDictionary] != nil)

        let name = try await MediaFile.prepare(heic, in: folder)
        #expect(name.hasSuffix(".jpg"))
        let source = try #require(CGImageSourceCreateWithURL(folder.appending(path: name) as CFURL, nil))
        #expect(CGImageSourceGetType(source) as String? == UTType.jpeg.identifier)
        let after = try #require(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
        #expect(after[kCGImagePropertyGPSDictionary] == nil)
        #expect((after[kCGImagePropertyOrientation] as? Int ?? 1) == 1)
        let width = try #require(after[kCGImagePropertyPixelWidth] as? Int), height = try #require(after[kCGImagePropertyPixelHeight] as? Int)
        #expect(height == MediaFile.longestSide && width < height)
    }

    @Test func aVideoBecomesH264InAnMP4WithoutItsPlace() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let mov = folder.appending(path: "in.mov")
        let writer = try AVAssetWriter(outputURL: mov, fileType: .mov)
        let place = AVMutableMetadataItem()
        place.identifier = .quickTimeMetadataLocationISO6709
        place.dataType = kCMMetadataBaseDataType_UTF8 as String
        place.value = "+51.5000-000.1000/" as NSString
        writer.metadata = [place]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.hevc, AVVideoWidthKey: 320, AVVideoHeightKey: 240])
        let frames = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
        writer.add(input)
        // an iPhone also writes where it is in a track of its own, beside the picture
        var about: CMFormatDescription?
        CMMetadataFormatDescriptionCreateWithMetadataSpecifications(allocator: nil, metadataType: kCMMetadataFormatType_Boxed, metadataSpecifications: [[
            kCMMetadataFormatDescriptionMetadataSpecificationKey_Identifier: AVMetadataIdentifier.quickTimeMetadataLocationISO6709.rawValue,
            kCMMetadataFormatDescriptionMetadataSpecificationKey_DataType: kCMMetadataDataType_QuickTimeMetadataLocation_ISO6709,
        ]] as CFArray, formatDescriptionOut: &about)
        let places = AVAssetWriterInput(mediaType: .metadata, outputSettings: nil, sourceFormatHint: try #require(about))
        let along = AVAssetWriterInputMetadataAdaptor(assetWriterInput: places)
        writer.add(places)
        #expect(writer.startWriting())
        writer.startSession(atSourceTime: .zero)
        for frame in 0..<10 {
            var buffer: CVPixelBuffer?
            CVPixelBufferCreate(nil, 320, 240, kCVPixelFormatType_32BGRA, nil, &buffer)
            while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
            #expect(frames.append(try #require(buffer), withPresentationTime: CMTime(value: CMTimeValue(frame), timescale: 10)))
        }
        input.markAsFinished()
        let here = AVMutableMetadataItem()
        here.identifier = .quickTimeMetadataLocationISO6709
        here.dataType = kCMMetadataDataType_QuickTimeMetadataLocation_ISO6709 as String
        here.value = "+51.5000-000.1000/" as NSString
        #expect(along.append(AVTimedMetadataGroup(items: [here], timeRange: CMTimeRange(start: .zero, duration: CMTime(value: 1, timescale: 1)))))
        places.markAsFinished()
        await writer.finishWriting()
        #expect(try await !AVURLAsset(url: mov).load(.metadata).isEmpty)
        #expect(try await AVURLAsset(url: mov).loadTracks(withMediaType: .metadata).count == 1)
        #expect(try Data(contentsOf: mov).range(of: Data("+51.5000".utf8)) != nil)

        let name = try await MediaFile.prepare(mov, in: folder)
        #expect(name.hasSuffix(".mp4"))
        let made = AVURLAsset(url: folder.appending(path: name))
        #expect(try await made.loadTracks(withMediaType: .metadata).isEmpty)
        #expect(try Data(contentsOf: folder.appending(path: name)).range(of: Data("+51.5000".utf8)) == nil)
        let track = try #require(try await made.loadTracks(withMediaType: .video).first)
        let format = try #require(try await track.load(.formatDescriptions).first)
        #expect(CMFormatDescriptionGetMediaSubType(format) == kCMVideoCodecType_H264)
        let words = try await made.load(.metadata).compactMap { $0.identifier?.rawValue }
        #expect(!words.contains { $0.lowercased().contains("location") || $0.contains("xyz") })
    }

    @Test func sendsAFileAsAForm() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appending(path: "a.jpg")
        try Data("picture".utf8).write(to: file)
        let server = PretendServer(201, #"{"id":"1","path":"https://example.test/a.jpg","name":"a.jpg"}"#)
        let saved = try await api(server).upload(file)
        #expect(saved == PostMedia(id: "1", path: "https://example.test/a.jpg"))
        let request = try #require(server.asked.withLock { $0.first })
        let line = try #require(request.value(forHTTPHeaderField: "content-type")?.split(separator: "boundary=").last)
        #expect(String(decoding: request.httpBody ?? Data(), as: UTF8.self) ==
            "--\(line)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.jpg\"\r\nContent-Type: image/jpeg\r\n\r\npicture\r\n--\(line)--\r\n")
    }
}
