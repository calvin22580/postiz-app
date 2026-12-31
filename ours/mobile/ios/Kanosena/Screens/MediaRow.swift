import PhotosUI
import SwiftUI

/// The post's photos and videos, in the order they go out.
struct MediaRow: View {
    let composer: Composer
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var picks: [PhotosPickerItem] = []
    @State private var picking = false
    @State private var camera = false
    @State private var library = false
    @State private var opened: DraftMedia.ID?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 10) {
                ForEach(Array(composer.draft.media.enumerated()), id: \.element.id) { place, item in
                    Button { opened = item.id } label: { MediaTile(composer: composer, item: item) }
                        .buttonStyle(.plain)
                        .draggable(item.id.uuidString)
                        .dropDestination(for: String.self) { ids, _ in
                            guard let id = ids.first.flatMap(UUID.init), let from = composer.draft.media.firstIndex(where: { $0.id == id }) else { return false }
                            withAnimation(still ? nil : .snappy) { composer.move(id, by: place - from) }
                            return true
                        }
                        .accessibilityLabel("\(item.isVideo ? String(localized: "Video") : String(localized: "Photo")) \(place + 1) of \(composer.draft.media.count)")
                        .accessibilityValue(composer.uploads[item.id]?.words ?? item.alt)
                        .accessibilityHint("Describe, move or remove it")
                }
                add
            }
            .padding(.horizontal, Look.edge)
        }
        .scrollIndicators(.hidden)
        .padding(.horizontal, -Look.edge)
        .photosPicker(isPresented: $picking, selection: $picks, maxSelectionCount: 30, selectionBehavior: .ordered, matching: .any(of: [.images, .videos]), preferredItemEncoding: .current)
        .onChange(of: picks) { _, items in
            for item in items {
                composer.add(isVideo: item.supportedContentTypes.contains { $0.conforms(to: .movie) }) { try await item.loadTransferable(type: PickedFile.self)?.url }
            }
            picks = []
        }
        .fullScreenCover(isPresented: $camera) {
            CameraView { composer.add(isVideo: $0, $1) }.ignoresSafeArea()
        }
        .sheet(isPresented: $library) { LibrarySheet { composer.add($0) } }
        .sheet(item: Binding { opened.map(Opened.init) } set: { opened = $0?.id }) { MediaSheet(composer: composer, id: $0.id) }
    }

    private struct Opened: Identifiable { let id: DraftMedia.ID }

    private var add: some View {
        Menu {
            Button("Photo library", systemImage: "photo.on.rectangle") { picking = true }
            if UIImagePickerController.isSourceTypeAvailable(.camera) { Button("Camera", systemImage: "camera") { camera = true } }
            Button("Already on Kanosena", systemImage: "square.grid.2x2") { library = true }
        } label: {
            let isFirst = composer.draft.media.isEmpty
            VStack(spacing: 6) {
                Image(systemName: "photo.badge.plus").font(.system(size: 24))
                Text(isFirst ? "Add photos or videos" : "Add").font(.ui(.footnote, .semibold)).multilineTextAlignment(.center)
            }
            .foregroundStyle(.violetText)
            .padding(8)
            .frame(minWidth: isFirst ? 180 : 96, minHeight: 96)
            .background(.violetSoft, in: .rect(cornerRadius: Look.small))
        }
        // the row scrolls sideways, so its words can't wrap
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityLabel("Add photos or videos")
    }
}

private struct MediaTile: View {
    let composer: Composer
    let item: DraftMedia

    var body: some View {
        let upload = composer.uploads[item.id]
        RemoteImage(url: composer.picture(item), size: 400) { _ in Rectangle().fill(.line) }
            .frame(width: 96, height: 96).clipShape(.rect(cornerRadius: Look.small))
            .overlay {
                switch upload {
                case .preparing(let done): veil { ProgressView(value: done).tint(.white).padding(12) }
                case .sending(let done): veil { ProgressView(value: done).tint(.white).padding(12) }
                case .failed: veil { Image(systemName: "exclamationmark.arrow.circlepath").font(.title2).foregroundStyle(.white) }
                case nil: if item.isVideo { Image(systemName: "play.circle.fill").font(.title).foregroundStyle(.white, .black.opacity(0.5)) }
                }
            }
            .overlay(alignment: .bottomLeading) {
                if !item.alt.isBlank { Text("Described").font(.ui(.caption, .semibold)).foregroundStyle(.white).padding(.horizontal, 6).padding(.vertical, 2).background(.black.opacity(0.6), in: .capsule).padding(6).dynamicTypeSize(...DynamicTypeSize.xLarge) }
            }
    }

    private func veil(@ViewBuilder _ content: () -> some View) -> some View {
        content().frame(maxWidth: .infinity, maxHeight: .infinity).background(.black.opacity(0.45), in: .rect(cornerRadius: Look.small))
    }
}

extension Composer.Upload {
    /// How far it is, read out loud.
    var words: String {
        switch self {
        case .preparing: String(localized: "Getting ready")
        case .sending(let done): String(localized: "Uploading, \(Int(done * 100)) per cent")
        case .failed: String(localized: "Didn’t upload")
        }
    }
}

/// One photo or video: describe it, move it, remove it.
private struct MediaSheet: View {
    @Environment(\.dismiss) private var dismiss
    let composer: Composer
    let id: DraftMedia.ID

    var body: some View {
        NavigationStack {
            ScrollView {
                if let place = composer.draft.media.firstIndex(where: { $0.id == id }) {
                    let item = composer.draft.media[place]
                    VStack(alignment: .leading, spacing: 16) {
                        if case .failed(let why) = composer.uploads[id] {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(why).font(.ui(.callout)).foregroundStyle(.problem)
                                Button("Try again") { composer.startUpload(id) }.buttonStyle(.quiet)
                            }
                            .card(fill: .problemSoft)
                        }
                        RemoteImage(url: composer.picture(item), size: 1200, mode: .fit) { _ in Rectangle().fill(.line).frame(height: 240) }
                            .frame(maxWidth: .infinity, maxHeight: 340).clipShape(.rect(cornerRadius: Look.small)).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Describe it").font(.ui(.headline, .semibold))
                            Text("For people who can’t see it. It’s read out loud to them.").font(.ui(.footnote)).foregroundStyle(.muted)
                            TextField("A tray of brown eggs on the counter", text: Binding { item.alt } set: { text in composer.update(id) { $0.alt = text } }, axis: .vertical)
                                .font(.ui()).lineLimit(2...).accessibilityLabel("Description")
                        }
                        .card()
                        if composer.draft.media.count > 1 {
                            HStack {
                                Button("Earlier", systemImage: "arrow.left") { composer.move(id, by: -1) }.disabled(place == 0)
                                Button("Later", systemImage: "arrow.right") { composer.move(id, by: 1) }.disabled(place == composer.draft.media.count - 1)
                            }
                            .buttonStyle(.quiet(wide: true))
                            Text("\(place + 1) of \(composer.draft.media.count)").font(.ui(.footnote)).foregroundStyle(.muted).frame(maxWidth: .infinity)
                        }
                        Button("Remove", systemImage: "trash") { dismiss(); composer.remove(id) }.buttonStyle(.words(.problem)).frame(maxWidth: .infinity)
                    }
                    .padding(Look.edge)
                }
            }
            .background(.cloud)
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Photo or video").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}

/// The photos and videos the business already has on Kanosena.
private struct LibrarySheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let add: ([MediaItem]) -> Void
    @State private var items = Loader<[MediaItem]>()
    @State private var page = 1
    @State private var pages = 1
    @State private var chosen: [MediaItem] = []

    var body: some View {
        NavigationStack {
            ScrollView {
                if let found = items.value {
                    if found.isEmpty {
                        Nothing(title: "Nothing here yet", text: "Photos and videos you add to posts are kept here.", symbol: "photo.on.rectangle")
                    }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 100), spacing: 8)], spacing: 8) {
                        ForEach(found) { tile($0) }
                        if page < pages { ProgressView().frame(height: 100).task { await more() } }
                    }
                    .padding(Look.edge)
                } else if let problem = items.problem {
                    ProblemScreen(problem: problem, retry: load)
                } else { Loading().padding(Look.edge) }
            }
            .background(.cloud)
            .task { await load() }
            .navigationTitle("On Kanosena").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button(chosen.isEmpty ? "Add" : "Add \(chosen.count)") { add(chosen); dismiss() }.disabled(chosen.isEmpty) }
            }
        }
    }

    private func tile(_ item: MediaItem) -> some View {
        let place = chosen.firstIndex { $0.id == item.id }
        return Button {
            if let place { chosen.remove(at: place) } else { chosen.append(item) }
        } label: {
            Color.line.aspectRatio(1, contentMode: .fit)
                .overlay { RemoteImage(url: Site.address(of: item.path), size: 400) { _ in Color.line } }
                .clipShape(.rect(cornerRadius: Look.small))
                .overlay(alignment: .topTrailing) {
                    if let place {
                        Text(place + 1, format: .number).font(.ui(.footnote, .bold)).foregroundStyle(.white)
                            .frame(minWidth: 26, minHeight: 26).background(.violet, in: .circle).padding(6)
                    }
                }
                .overlay { RoundedRectangle(cornerRadius: Look.small).strokeBorder(place == nil ? .clear : Color.violet, lineWidth: 3) }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.alt.flatMap { $0.isBlank ? nil : $0 } ?? item.createdAt.map { String(localized: "Added \(When().exact($0))") } ?? String(localized: "Photo or video"))
        .accessibilityAddTraits(place == nil ? [] : .isSelected)
    }

    private func load() async {
        let api = model.api
        await items.load {
            let answer: MediaPage = try await api.get("media", ["page": "1"])
            await MainActor.run { page = 1; pages = answer.pages }
            return answer.results
        }
    }

    private func more() async {
        guard let answer: MediaPage = try? await model.api.get("media", ["page": "\(page + 1)"]) else { return }
        page += 1
        items.change { list in list += answer.results.filter { new in !list.contains { $0.id == new.id } } }
    }
}

private struct CameraView: UIViewControllerRepresentable {
    @Environment(\.dismiss) private var dismiss
    let done: (_ isVideo: Bool, _ load: @escaping Composer.Load) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
        camera.videoQuality = .typeHigh
        camera.delegate = context.coordinator
        return camera
    }
    func updateUIViewController(_ camera: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let view: CameraView
        init(_ view: CameraView) { self.view = view }
        func imagePickerController(_ camera: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            let file = URL.temporaryDirectory.appending(path: UUID().uuidString)
            if let movie = info[.mediaURL] as? URL {
                // the camera removes its own once it has closed
                let copy = file.appendingPathExtension(movie.pathExtension)
                let moved = Result { try FileManager.default.moveItem(at: movie, to: copy) }
                view.done(true) { try moved.get(); return copy }
            } else if let photo = (info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.95) {
                let copy = file.appendingPathExtension("jpg")
                view.done(false) { try photo.write(to: copy); return copy }
            } else {
                view.done(false) { nil }
            }
            view.dismiss()
        }
        func imagePickerControllerDidCancel(_ camera: UIImagePickerController) { view.dismiss() }
    }
}
