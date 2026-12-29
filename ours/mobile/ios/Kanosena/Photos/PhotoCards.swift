import PhotosUI
import SwiftUI

/// On Home, right under the greeting: turning photos into posts, and how the
/// last ones are getting on.
struct PhotoCards: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var picking = false
    @State private var picks: [PhotosPickerItem] = []

    var body: some View {
        let desk = model.photos
        // somebody new connects a channel first: that is the one next step
        if desk.setup?.on == true, model.channels.value?.isEmpty != true || desk.setup?.batches.isEmpty == false {
            VStack(alignment: .leading, spacing: 10) {
                Text("Turn your photos into posts").font(.ui(.title3, .bold)).accessibilityAddTraits(.isHeader)
                let text = Text(desk.setup?.askAll == true ? "We write them, and you say yes to each." : "We write them and schedule them for you.").font(.ui(.callout))
                // the largest text would push the button under the tabs
                if !textSize.isAccessibilitySize { text }
                Button("Choose photos") { picking = true }.buttonStyle(.main).padding(.top, 4)
                if textSize.isAccessibilitySize { text }
                if desk.setup?.batches.isEmpty == false {
                    Button(PhotoWords.last(desk.waiting)) { model.photoPage = .past }.buttonStyle(.words(.onButter)).frame(maxWidth: .infinity)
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
            if let notice = desk.notice {
                VStack(alignment: .leading, spacing: 8) {
                    Text(notice).font(.ui(.callout))
                    Button("OK") { desk.readNotice() }.buttonStyle(.words)
                }
                .card(fill: .violetSoft)
            }
            ForEach(desk.unsent) { batch in
                card(.phone(batch.id), title: title(batch), text: text(batch), symbol: batch.press == nil ? "photo.stack" : "arrow.up.circle")
            }
            ForEach(desk.stuck) { result in
                card(.server(result.id), title: String(localized: "Not all undone yet"), text: PhotoWords.still(result.still), symbol: "exclamationmark.circle")
            }
            ForEach(desk.writing) { answer in
                card(.server(desk.root(of: answer.id)), title: String(localized: "Writing your posts"), text: String(localized: "From \(PhotoWords.photos(answer.photos)). You’ll find them here when they’re ready."), symbol: "pencil.and.scribble")
            }
            ForEach(desk.news.compactMap(desk.result)) { result in
                card(.server(result.id), title: title(result), text: text(result), symbol: result.state == .failed || result.planned.isEmpty && !(result.needsYou + result.unused).isEmpty ? "exclamationmark.circle" : "checkmark.circle")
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
        if batch.press == nil, batch.before != nil { return PhotoWords.mayStand }
        if batch.press == nil { return String(localized: "\(PhotoWords.photos(batch.photos.count)), nothing scheduled yet.") }
        if let trouble = model.photos.troubles[batch.id] { return PhotoWords.sent(batch) + ". " + PhotoWords.waiting(trouble) }
        return model.photos.resumed.contains(batch.id) ? String(localized: "Carrying on now: \(PhotoWords.sent(batch)).") : PhotoWords.sent(batch)
    }

    private func title(_ result: PhotoResult) -> String {
        if result.state == .failed { return String(localized: "Your photos didn’t turn into posts") }
        return result.planned.isEmpty && !result.needsYou.isEmpty ? PhotoWords.asks(result) : PhotoWords.title(result)
    }

    private func text(_ result: PhotoResult) -> String {
        if let remark = model.photos.remarks[result.id] { return remark }
        if result.state == .failed { return result.first.reason ?? String(localized: "Nothing was scheduled.") }
        let parts = [PhotoWords.others(result), !result.planned.isEmpty && !result.needsYou.isEmpty ? PhotoWords.needYou(result.needsYou.count) : nil].compactMap(\.self)
        if !parts.isEmpty { return parts.joined(separator: ", ") }
        if result.planned.isEmpty, result.needsYou.isEmpty, !result.unused.isEmpty { return String(localized: "None of these photos was used.") }
        if result.noneYet { return String(localized: "Nothing is scheduled yet.") }
        return result.firstDate.map { String(localized: "The first goes out \(When().near($0)).") } ?? String(localized: "Tap to look at them.")
    }
}
