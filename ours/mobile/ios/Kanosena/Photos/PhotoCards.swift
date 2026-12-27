import PhotosUI
import SwiftUI

/// On Home, right under the greeting: turning photos into posts, and how the
/// last ones are getting on.
struct PhotoCards: View {
    @Environment(AppModel.self) private var model
    @State private var picking = false
    @State private var picks: [PhotosPickerItem] = []

    var body: some View {
        let desk = model.photos
        if desk.setup?.on == true {
            VStack(alignment: .leading, spacing: 10) {
                Text("Turn your photos into posts").font(.ui(.title3, .bold)).accessibilityAddTraits(.isHeader)
                Text("We write them and schedule them for you.").font(.ui(.callout))
                Button("Choose photos") { picking = true }.buttonStyle(.main).padding(.top, 4)
                if desk.setup?.batches.isEmpty == false {
                    Button("Your last photos") { model.photoPage = .past }.font(.ui(.callout, .semibold)).foregroundStyle(.onButter).frame(maxWidth: .infinity, minHeight: 44)
                }
            }
            .foregroundStyle(.onButter)
            .card(fill: .butter)
            .photosPicker(isPresented: $picking, selection: $picks, maxSelectionCount: desk.setup?.most, selectionBehavior: .ordered, matching: .images, preferredItemEncoding: .current)
            .onChange(of: picks) { _, items in
                guard !items.isEmpty else { return }
                picks = []
                if let id = desk.begin(items.map { item in { try await item.loadTransferable(type: PickedFile.self)?.url } }) { model.photoPage = .phone(id) }
            }
        }
        if model.photoPage == nil {
            ForEach(desk.unsent) { batch in
                card(.phone(batch.id), title: title(batch), text: text(batch), symbol: batch.press == nil ? "photo.stack" : "arrow.up.circle")
            }
            ForEach(desk.writing) { answer in
                card(.server(answer.id), title: String(localized: "Writing your posts"), text: String(localized: "From \(PhotoWords.photos(answer.photos)). You’ll find them here when they’re ready."), symbol: "pencil.and.scribble")
            }
            ForEach(desk.news.compactMap { desk.answers[$0] }) { answer in
                card(.server(answer.id), title: title(answer), text: text(answer), symbol: answer.state == .failed ? "exclamationmark.circle" : "checkmark.circle")
            }
        }
    }

    private func card(_ page: PhotoPage, title: String, text: String, symbol: String) -> some View {
        Button { model.photoPage = page } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: symbol).font(.system(size: 22)).foregroundStyle(.violetText).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.ui(.callout, .semibold))
                    Text(text).font(.ui(.footnote)).foregroundStyle(.muted)
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.muted).accessibilityHidden(true)
            }
            .card(fill: .violetSoft)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }

    private func title(_ batch: PhotoBatch) -> String {
        if batch.press == nil { return batch.refusal == nil ? String(localized: "Carry on with your photos") : String(localized: "Your photos weren’t sent") }
        return model.photos.resumed.contains(batch.id) ? String(localized: "Your photos weren’t all sent yet") : String(localized: "Sending your photos")
    }

    private func text(_ batch: PhotoBatch) -> String {
        if let refusal = batch.refusal { return refusal }
        if batch.press == nil { return String(localized: "\(PhotoWords.photos(batch.photos.count)), nothing scheduled yet.") }
        if let trouble = model.photos.troubles[batch.id] { return PhotoWords.sent(batch) + ". " + PhotoWords.waiting(trouble) }
        return model.photos.resumed.contains(batch.id) ? String(localized: "Carrying on now: \(PhotoWords.sent(batch)).") : PhotoWords.sent(batch)
    }

    private func title(_ answer: PhotoAnswer) -> String {
        if answer.state == .failed { return String(localized: "Your photos didn’t turn into posts") }
        return answer.planned.isEmpty ? PhotoWords.needYou(answer.needsYou.count) : PhotoWords.scheduled(answer.planned.count)
    }

    private func text(_ answer: PhotoAnswer) -> String {
        if answer.state == .failed { return answer.reason ?? String(localized: "Nothing was scheduled.") }
        if !answer.planned.isEmpty, !answer.needsYou.isEmpty { return PhotoWords.needYou(answer.needsYou.count) }
        return answer.first.map { String(localized: "The first goes out \(When().near($0)).") } ?? String(localized: "Tap to look at them.")
    }
}
