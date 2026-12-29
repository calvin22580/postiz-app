import PhotosUI
import SwiftUI

struct WriteScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let composer: Composer
    @State private var asksNow = false
    @State private var asksAway = false
    @State private var asksOver = false
    @State private var isTyping = false
    @FocusState private var isWriting: Bool

    /// Nothing connected yet, so there is nowhere to post to.
    private var isNowhere: Bool { !composer.isEditing && model.channels.value?.isEmpty == true }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if composer.draft.unsure != nil { unsure }
                    if composer.isStale, !composer.draft.asItIs { stale }
                    Group {
                        if isNowhere { FirstChannel() } else { ChannelRow(composer: composer) }
                        words
                        MediaRow(composer: composer)
                        differentWords
                        if !isNowhere { WhenCard(composer: composer) }
                        ForEach(composer.draft.channels, id: \.self) { ChannelNeeds(composer: composer, channel: $0) }
                    }
                    .disabled(composer.isLocked || composer.isStale)
                    .opacity(composer.draft.unsure != nil || composer.isStale ? 0.6 : 1)
                }
                .padding(Look.edge)
            }
            .background(.cloud)
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom) { bottom.dynamicTypeSize(...DynamicTypeSize.accessibility1) }
            .navigationTitle(composer.isEditing ? "Edit post" : "New post")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar }
        }
        .task { await composer.open() }
        .task(id: FreeTime(composer.draft)) { await composer.followFreeTime() }
        .onChange(of: model.channels.updated) { composer.dropGone() }
        .task(id: Words(composer.draft)) { await composer.checkLength() }
        .onChange(of: composer.done) { _, done in if done != nil { dismiss() } }
        .interactiveDismissDisabled(composer.step != .writing)
        .alert(isAgain ? "Post it again now?" : "Post now?", isPresented: $asksNow) {
            Button("Post now") { Task { if composer.draft.unsure == nil { await composer.save(.now) } else { await composer.tryAgain() } } }
            Button("Cancel", role: .cancel) {}
        } message: { if isAgain { Text(Again.check(names)) } else { Text("It goes out straight away on \(names).") } }
        .alert("Throw this away?", isPresented: $asksAway) {
            Button(composer.isEditing ? "Throw away my changes" : "Throw away", role: .destructive) { composer.throwAway() }
            Button("Keep writing", role: .cancel) {}
        } message: { Text(composer.isEditing ? "The post itself stays as it was." : "What you wrote will be gone from this phone.") }
        .alert("Save it again?", isPresented: $asksOver) {
            Button(composer.draft.isTooLate() ? "It isn’t there, choose a new time" : "It isn’t there, save it again") { composer.startOver() }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Look in your queue first. If the post is already there, saving again would post it twice.") }
    }

    private struct FreeTime: Equatable {
        let isWanted: Bool, channels: [String]
        init(_ draft: Draft) { isWanted = draft.timing == .nextFree && draft.unsure == nil; channels = draft.channels }
    }
    private struct Words: Equatable {
        let text: String, textFor: [String: String], channels: [String]
        init(_ draft: Draft) { text = draft.text; textFor = draft.textFor; channels = draft.channels }
    }

    private var isAgain: Bool { composer.draft.original?.state == .failed }

    private var names: String {
        composer.draft.channels.compactMap { model.channel($0).map { model.kindName($0.kind) } }.formatted(.list(type: .and).locale(When.locale))
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() }.disabled(composer.step != .writing) }
        if composer.draft.unsure == nil, !composer.draft.asItIs, !composer.draft.isEmpty {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    if composer.draft.original == nil || composer.draft.original?.state == .draft {
                        Button("Save as draft", systemImage: "tray.and.arrow.down") { Task { await composer.save(.draft) } }
                    }
                    Button(composer.isEditing ? "Throw away my changes" : "Throw away", systemImage: "trash", role: .destructive) { asksAway = true }
                } label: { Image(systemName: "ellipsis") }
                .accessibilityLabel("More")
                .disabled(composer.isLocked)
            }
        }
    }

    // MARK: The words

    private var words: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField("What do you want to say?", text: composer.binding(\.text), axis: .vertical)
                .font(.ui()).lineLimit(5...).focused($isWriting)
                .accessibilityLabel("Your post")
            // said once it starts to matter
            if let length = composer.length, length.isOver || length.isNear { LengthLine(length: length) }
        }
        .card()
        .contentShape(.rect)
        .onTapGesture { isWriting = true }
    }

    @ViewBuilder private var differentWords: some View {
        let chosen = composer.draft.channels.compactMap(model.channel)
        Group {
            // always shown when there are any: they are what goes out
            ForEach(chosen.filter { composer.draft.textFor[$0.id] != nil }) { channel in
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        ChannelBadge(kind: channel.kind, picture: channel.picture, size: 24)
                        Text("Just for \(model.kindName(channel.kind))").font(.ui(.subheadline, .semibold))
                        Spacer()
                        Button("Use the same words") { composer.change { $0.textFor[channel.id] = nil } }.buttonStyle(.words)
                    }
                    TextField("What do you want to say?", text: Binding {
                        composer.draft.textFor[channel.id] ?? ""
                    } set: { text in composer.change { $0.textFor[channel.id] = text } }, axis: .vertical)
                    .font(.ui()).lineLimit(3...)
                    .accessibilityLabel("Your post for \(model.kindName(channel.kind))")
                }
                .card()
            }
            let same = chosen.filter { composer.draft.textFor[$0.id] == nil }
            if chosen.count > 1, !same.isEmpty {
                Menu {
                    ForEach(same) { channel in
                        Button("Change it just for \(model.kindName(channel.kind))") { composer.change { $0.textFor[channel.id] = $0.text } }
                    }
                } label: { Label("Different words for one channel", systemImage: "text.badge.plus") }
                .buttonStyle(.words)
            }
        }
    }

    // MARK: The bottom

    private var bottom: some View {
        VStack(spacing: 10) {
            ForEach(composer.problems, id: \.self) { problem in
                Label(problem, systemImage: "exclamationmark.circle")
                    .font(.ui(.subheadline, .medium)).foregroundStyle(.problem)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if composer.isFull {
                Label("This phone is full, so your post isn’t being kept. Free up some space.", systemImage: "exclamationmark.circle")
                    .font(.ui(.subheadline, .medium)).foregroundStyle(.problem)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if composer.draft.unsure != nil, composer.draft.isTooLate() {
                Button("Look in the queue") { look() }.buttonStyle(.main).disabled(composer.step != .writing)
            } else if composer.draft.unsure != nil {
                Button("Try again") {
                    if composer.draft.unsure?.kind == .now { asksNow = true } else { Task { await composer.tryAgain() } }
                }.buttonStyle(.main(busy: composer.step == .saving)).disabled(composer.step != .writing)
            } else if composer.draft.asItIs {
                Button("Go back to the post") { composer.throwAway() }.buttonStyle(.main)
            } else if isNowhere {
                Text("Your words are kept on this phone until a channel is connected.").font(.ui(.footnote)).foregroundStyle(.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else if !composer.isStale {
                HStack(spacing: 10) {
                    if isTyping {
                        Button("Hide the keyboard", systemImage: "keyboard.chevron.compact.down") {
                            UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                        }
                        .labelStyle(.iconOnly).buttonStyle(.quiet)
                    }
                    Button(label) { press() }.buttonStyle(.main(busy: composer.step != .writing)).disabled(composer.step != .writing)
                }
            }
        }
        .padding(.horizontal, Look.edge).padding(.vertical, 12)
        .background(.cloud)
        .overlay(alignment: .top) { Divider().overlay(.line) }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in isTyping = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in isTyping = false }
        .onChange(of: composer.problems) { _, new in
            if let first = new.first { AccessibilityNotification.Announcement(first).post() }
        }
    }

    private var label: String {
        switch composer.draft.mainKind {
        case .now: String(localized: "Post now")
        case .update: String(localized: "Save changes")
        default: composer.draft.date.map { String(localized: "Schedule for \(When().near($0))") } ?? String(localized: "Schedule")
        }
    }

    private func press() {
        isWriting = false
        let kind = composer.draft.mainKind
        if kind == .now, composer.missing(.now).isEmpty { asksNow = true } else { Task { await composer.save(kind) } }
    }

    /// Where the post is, if it was saved after all.
    private func look() {
        model.queueList = composer.draft.whereToLook()
        model.tab = .queue
        dismiss()
    }

    private var unsure: some View {
        let isLate = composer.draft.isTooLate()
        return VStack(alignment: .leading, spacing: 10) {
            Text("We couldn’t confirm it saved").font(.ui(.headline, .semibold))
            Text(isLate ? "Its time has passed, so trying again could post it straight away. Look for it in the queue first." : "It may have worked. Trying again is safe: it can’t be posted twice.").font(.ui(.callout))
            if isLate {
                Button("It isn’t there, choose a new time") { asksOver = true }.buttonStyle(.words)
            } else {
                Button("Look in the queue") { look() }.buttonStyle(.words)
                if composer.tries > 0 { Button("It isn’t there, save it again") { asksOver = true }.buttonStyle(.words) }
            }
        }
        .card(fill: .violetSoft)
        .disabled(composer.step != .writing)
    }

    private var stale: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("This post was changed since you opened it").font(.ui(.headline, .semibold))
            Text("Nothing was saved. You can put your version on top, or look at the newer one.").font(.ui(.callout))
            Button("Keep what I wrote") { Task { await composer.reload(keepingMine: true) } }.buttonStyle(.quiet)
            Button("Show the newer one") { Task { await composer.reload(keepingMine: false) } }.buttonStyle(.words)
        }
        .card(fill: .violetSoft)
        .disabled(composer.step != .writing)
    }
}

private struct LengthLine: View {
    @Environment(AppModel.self) private var model
    let length: Composer.Length
    var body: some View {
        let name = model.channel(length.channel).map { model.kindName($0.kind) } ?? ""
        Text(length.isOver ? "Too long for \(name)" : "\(length.left) left for \(name)")
            .font(.ui(.footnote, length.isOver ? .semibold : .regular)).monospacedDigit()
            .foregroundStyle(length.isOver ? .problem : .muted)
            .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

// MARK: Where

private struct ChannelRow: View {
    @Environment(AppModel.self) private var model
    let composer: Composer
    @State private var about: Channel?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    if composer.isEditing {
                        ForEach(composer.draft.channels.compactMap(model.channel)) { chip($0, isOn: true) }
                    } else {
                        ForEach(composer.channels) { channel in
                            let isOn = composer.draft.channels.contains(channel.id)
                            Button { if composer.canWrite(channel) || isOn { composer.toggle(channel) } else { about = channel } } label: { chip(channel, isOn: isOn) }
                                .buttonStyle(.plain)
                                .accessibilityAddTraits(isOn ? .isSelected : [])
                        }
                    }
                }
                .padding(.horizontal, Look.edge)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -Look.edge)
            if composer.draft.channels.compactMap(model.channel).contains(where: { model.isPractice($0.kind) }) { PracticeLabel() }
        }
        .alert(about.map { model.kindTitle($0.kind) } ?? "", isPresented: Binding { about != nil } set: { if !$0 { about = nil } }, presenting: about) { _ in
            Link("Open the website", destination: Site.website)
            Button("Close", role: .cancel) {}
        } message: { channel in
            Text(needsConnecting(channel) ? "This channel needs connecting again on the website first." : "Posts for this channel are written on the website.")
        }
    }

    private func chip(_ channel: Channel, isOn: Bool) -> some View {
        let same = composer.channels.filter { $0.kind == channel.kind }.count > 1
        // said in words and with a mark, not only by being faint
        let why: (words: String, symbol: String)? = composer.canWrite(channel) || composer.isEditing ? nil
            : needsConnecting(channel) ? (String(localized: "Needs connecting again"), "exclamationmark.circle.fill")
            : (String(localized: "Written on the website"), "arrow.up.right.circle.fill")
        return VStack(spacing: 6) {
            ChannelBadge(kind: channel.kind, picture: channel.picture, size: 48)
                .opacity(composer.canWrite(channel) || composer.isEditing ? isOn ? 1 : 0.55 : 0.3)
                .padding(5)
                .overlay { RoundedRectangle(cornerRadius: 18).strokeBorder(isOn ? Color.violet : .clear, lineWidth: 2.5) }
                .overlay(alignment: .topTrailing) {
                    if isOn { Image(systemName: "checkmark.circle.fill").font(.system(size: 20)).foregroundStyle(.white, .violet) }
                    else if let why { Image(systemName: why.symbol).font(.system(size: 18)).foregroundStyle(.white, .muted) }
                }
            Text(same ? channel.name : model.kindTitle(channel.kind))
                .font(.ui(.caption, isOn ? .semibold : .regular)).foregroundStyle(isOn ? .ink : .muted)
                .lineLimit(2).multilineTextAlignment(.center)
        }
        .frame(minWidth: 68, maxWidth: 170)
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(model.kindTitle(channel.kind)), \(channel.name)")
        .accessibilityValue(why?.words ?? "")
    }

    private func needsConnecting(_ channel: Channel) -> Bool { channel.needsConnecting || channel.disabled }
}

// MARK: What a channel needs

private struct ChannelNeeds: View {
    @Environment(AppModel.self) private var model
    let composer: Composer
    let channel: String
    @State private var isOpen = false

    var body: some View {
        if let found = model.channel(channel), let kind = composer.kind(channel), !kind.fields.isEmpty {
            let needed = kind.fields.filter { $0.required == true }, rest = kind.fields.filter { $0.required != true }
            VStack(alignment: .leading, spacing: 12) {
                ForEach(needed) { FieldRow(composer: composer, channel: channel, field: $0) }
                if !rest.isEmpty {
                    DisclosureGroup(isExpanded: $isOpen) {
                        VStack(alignment: .leading, spacing: 12) { ForEach(rest) { FieldRow(composer: composer, channel: channel, field: $0) } }.padding(.top, 12)
                    } label: {
                        HStack(spacing: 10) {
                            ChannelBadge(kind: found.kind, size: 24)
                            Text("More for \(model.kindName(found.kind))").font(.ui(.callout, .medium)).foregroundStyle(.ink)
                        }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect)
                    }
                    .tint(.violetText)
                }
            }
            .card()
        }
    }
}

private struct FieldRow: View {
    @Environment(AppModel.self) private var model
    let composer: Composer
    let channel: String
    let field: PhoneOverview.Field
    @State private var list = Loader<[Choice]>()

    struct Choice: Decodable, Identifiable, Sendable { let id: String, name: String }
    private struct Ask: Encodable { struct Nothing: Encodable {}; let id: String, name: String; let data = Nothing() }

    private var value: Binding<String> {
        Binding { composer.setting(channel, field.setting)?.string ?? "" } set: { composer.set(channel, field.setting, to: .string($0)) }
    }

    var body: some View {
        switch field.type {
        case .switch:
            Toggle(isOn: Binding { composer.setting(channel, field.setting)?.bool ?? false } set: { composer.set(channel, field.setting, to: .bool($0)) }) { title }
                .tint(.violet)
        case .choice:
            row { Picker(field.label, selection: value) { ForEach(field.options ?? [], id: \.self) { Text($0.label).tag($0.value) } } }
        case .text:
            VStack(alignment: .leading, spacing: 6) {
                title
                TextField(field.label, text: Binding { value.wrappedValue } set: { value.wrappedValue = String($0.prefix(field.maxLength ?? .max)) }, axis: .vertical)
                    .font(.ui()).padding(12).background(.cloud, in: .rect(cornerRadius: Look.small))
            }
        case .list:
            row {
                if let choices = list.value {
                    Picker(field.label, selection: value) {
                        Text("Choose").tag("")
                        ForEach(choices) { Text($0.name).tag($0.id) }
                    }
                } else if list.problem != nil {
                    Button("Try again") { Task { await load() } }.buttonStyle(.words)
                } else { ProgressView() }
            }
            .task { await load() }
        }
    }

    private var title: some View { Text(field.label).font(.ui(.callout)) }

    private func row(@ViewBuilder _ control: () -> some View) -> some View {
        ViewThatFits {
            HStack { title; Spacer(); control().labelsHidden() }
            VStack(alignment: .leading) { title; control().labelsHidden() }
        }
        .tint(.violetText)
    }

    private func load() async {
        let api = model.api, ask = Ask(id: channel, name: field.list ?? "")
        await list.load { try API.read(try await api.send("POST", "integrations/function", ask).data) }
    }
}

// MARK: When

private struct WhenCard: View {
    let composer: Composer
    /// The calendar loses its month when this changes under it.
    @State private var start = Date.now

    var body: some View {
        let draft = composer.draft
        VStack(alignment: .leading, spacing: 4) {
            Text("When").font(.ui(.headline, .semibold)).accessibilityAddTraits(.isHeader)
            option(.nextFree, "Next free time", detail: draft.timing == .nextFree ? draft.date.map { When().near($0) } : nil)
            option(.picked, "Pick a time")
            if draft.timing == .picked {
                DatePicker("Day and time", selection: Binding { draft.date ?? MoveSheet.nextHour } set: { date in composer.change { $0.date = date } },
                           in: min(draft.date ?? start, start)..., displayedComponents: [.date, .hourAndMinute])
                    .labelsHidden().tint(.violet).padding(.leading, 34).padding(.bottom, 8)
                    .environment(\.locale, When.locale).environment(\.calendar, When().calendar).environment(\.timeZone, When().zone)
                AbroadLine().padding(.leading, 34).padding(.bottom, 8)
            }
            option(.now, "Now")
        }
        .card()
    }

    private func option(_ timing: Draft.Timing, _ title: LocalizedStringKey, detail: String? = nil) -> some View {
        let isOn = composer.draft.timing == timing
        return Button {
            composer.change { draft in
                draft.timing = timing
                if timing == .picked, (draft.date ?? .distantPast) <= .now { draft.date = MoveSheet.nextHour }
            }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: isOn ? "largecircle.fill.circle" : "circle").foregroundStyle(isOn ? .violetText : .muted).imageScale(.large)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.ui(.callout, isOn ? .semibold : .regular))
                    if let detail { Text(detail.prefix(1).uppercased() + detail.dropFirst()).font(.ui(.footnote)).foregroundStyle(.muted) }
                }
                Spacer()
            }
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}
