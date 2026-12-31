import SwiftUI

/// Light, dark, or whatever the phone does.
enum Appearance: String, CaseIterable {
    case phone, light, dark
    static let key = "appearance"

    var title: LocalizedStringKey {
        switch self { case .phone: "As my phone"; case .light: "Light"; case .dark: "Dark" }
    }

    /// On the windows, so that sheets follow too.
    @MainActor func apply() {
        let style: UIUserInterfaceStyle = switch self { case .phone: .unspecified; case .light: .light; case .dark: .dark }
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes { for window in scene.windows { window.overrideUserInterfaceStyle = style } }
    }
}

struct AccountScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @AppStorage(Appearance.key) private var appearance = Appearance.phone
    @State private var leaving = false
    @State private var notifier = Notifier.shared

    var body: some View {
        NavigationStack {
            List {
                Group {
                    businesses
                    channels
                    notices
                    Section("Appearance") {
                        Picker("Appearance", selection: $appearance) { ForEach(Appearance.allCases, id: \.self) { Text($0.title).tag($0) } }
                            .pickerStyle(.inline).labelsHidden()
                    }
                    Section("Help") {
                        link("Help with your first post", Site.website.appending(path: "help-first-post.html"))
                        link("When a post doesn’t go out", Site.website.appending(path: "help-post-problem.html"))
                        link("Email us", URL(string: "mailto:support@kanosena.com")!, symbol: "envelope")
                    }
                    Section("About") {
                        link("Privacy", Site.website.appending(path: "privacy.html"))
                        link("Terms", Site.website.appending(path: "terms.html"))
                        link("Source code", Site.sourceCode)
                    }
                    Section {
                        link("Delete my account", Site.website.appending(path: "settings").appending(queryItems: [URLQueryItem(name: "tab", value: "global_settings")]))
                        Button("Sign out", role: .destructive) { leaving = true }
                            .foregroundStyle(.problem)
                            .alert("Sign out of Kanosena?", isPresented: $leaving) {
                                Button("Sign out", role: .destructive) { model.signOut() }
                                Button("Cancel", role: .cancel) {}
                            } message: {
                                Text(hasDrafts ? "Your scheduled posts still go out. The post you haven’t finished stays on this phone until you sign in again." : "Your scheduled posts still go out.")
                            }
                    } footer: {
                        VStack(alignment: .leading, spacing: 4) {
                            if let email = model.email { Text("Signed in as \(email)") }
                            Text("Version \(Site.version)")
                        }
                        .font(.ui(.footnote)).foregroundStyle(.muted)
                    }
                }
                .listRowBackground(Color.card)
            }
            .font(.ui(.callout))
            .scrollContentBackground(.hidden)
            .background(.cloud)
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .onChange(of: appearance) { appearance.apply() }
            .task { await notifier.opened() }
        }
    }

    private var hasDrafts: Bool { !model.myDrafts.isEmpty }

    private func link(_ title: LocalizedStringKey, _ url: URL, symbol: String = "arrow.up.right") -> some View {
        Link(destination: url) {
            HStack {
                Text(title).foregroundStyle(.ink)
                Spacer()
                Image(systemName: symbol).font(.footnote).foregroundStyle(.muted).accessibilityHidden(true)
            }
            .contentShape(.rect)
        }
    }

    private var businesses: some View {
        Section("Business") {
            ForEach(model.businesses) { business in
                Button {
                    dismiss()
                    Task { await model.switch(to: business) }
                } label: {
                    HStack {
                        Text(business.name).foregroundStyle(.ink)
                        Spacer()
                        if business.id == model.business?.id { Image(systemName: "checkmark").foregroundStyle(.violetText).accessibilityHidden(true) }
                    }
                }
                .accessibilityAddTraits(business.id == model.business?.id ? .isSelected : [])
            }
        }
    }

    private var channels: some View {
        Section("Channels") {
            ForEach(model.channels.value ?? []) { channel in
                HStack(spacing: 12) {
                    ChannelBadge(kind: channel.kind, picture: channel.picture, size: 32).alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(model.kindTitle(channel.kind)).font(.ui(.callout, .medium))
                        Text(channel.name).font(.ui(.footnote)).foregroundStyle(.muted)
                        if model.isPractice(channel.kind) { Text("Its posts never leave Kanosena").font(.ui(.footnote)).foregroundStyle(.muted) }
                        else if channel.needsConnecting {
                            HStack(spacing: 6) { Image(systemName: "link"); Text("Needs connecting again") }.font(.ui(.footnote, .medium)).foregroundStyle(.problem)
                        } else if channel.disabled { Text("Switched off").font(.ui(.footnote)).foregroundStyle(.muted) }
                    }
                }
                .accessibilityElement(children: .combine)
            }
            link("Connect channels on the website", Site.channels)
        }
    }

    @ViewBuilder private var notices: some View {
        if model.overview?.notifications?.iphone == true {
            Section {
                switch notifier.permission {
                case .notDetermined: Button("Turn on notifications") { Task { await notifier.ask() } }
                case .denied:
                    Text("They’re turned off for Kanosena in your phone’s settings.")
                    Button("Open settings") { if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) } }
                default:
                    toggle("When a post goes out", \.sent)
                    toggle("When a post doesn’t go out", \.failed)
                    toggle("Other news", \.other)
                }
                if let problem = notifier.problem { Text(problem.words).font(.ui(.footnote)).foregroundStyle(.problem) }
            } header: { Text("Notifications") }
        }
    }

    private func toggle(_ title: LocalizedStringKey, _ choice: WritableKeyPath<NoticeChoices, Bool>) -> some View {
        Toggle(title, isOn: Binding { notifier.choices[keyPath: choice] } set: { isOn in
            var new = notifier.choices
            new[keyPath: choice] = isOn
            Task { await notifier.choose(new) }
        })
        .tint(.violet)
    }
}
