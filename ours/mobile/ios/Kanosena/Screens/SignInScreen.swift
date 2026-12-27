import SwiftUI

struct SignInScreen: View {
    @Environment(AppModel.self) private var model
    @State private var email = ""
    @State private var password = ""
    @State private var showing = false
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var focus: Field?
    private enum Field { case email, password }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image(.mark).resizable().frame(width: 64, height: 64).rotationEffect(.degrees(-6)).accessibilityLabel("Kanosena")
                Text("Welcome back").font(.display(30)).accessibilityAddTraits(.isHeader)
                if let note = model.signInNote { Text(note).font(.ui(.callout)).foregroundStyle(.muted) }

                VStack(alignment: .leading, spacing: 16) {
                    field("Email", .email) {
                        TextField("", text: $email)
                            .textContentType(.username).keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .submitLabel(.next).focused($focus, equals: .email)
                            .onSubmit { focus = .password }
                            .accessibilityLabel("Email")
                    }
                    field("Password", .password) {
                        HStack {
                            Group {
                                if showing { TextField("", text: $password) } else { SecureField("", text: $password) }
                            }
                            .textContentType(.password)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .submitLabel(.go).focused($focus, equals: .password)
                            .onSubmit { Task { await signIn() } }
                            .accessibilityLabel("Password")
                            Button { showing.toggle() } label: {
                                Image(systemName: showing ? "eye.slash" : "eye").frame(width: 44, height: 44)
                            }
                            .accessibilityLabel(showing ? "Hide password" : "Show password")
                        }
                    }
                    if let problem {
                        Label(problem, systemImage: "exclamationmark.circle")
                            .font(.ui(.callout, .medium)).foregroundStyle(.problem)
                    }
                    Button("Sign in") { Task { await signIn() } }
                        .buttonStyle(.main(busy: busy))
                        .disabled(busy || email.isEmpty || password.isEmpty)
                }
                .card()

                VStack(alignment: .leading, spacing: 4) {
                    Text("Use the account you made on kanosena.com.").foregroundStyle(.muted)
                    Link("Forgotten your password?", destination: AppModel.website.appending(path: "auth/forgot"))
                        .buttonStyle(.words)
                }
                .font(.ui(.callout))
            }
            .padding(.horizontal, 20).padding(.vertical, 40)
            .frame(maxWidth: 520).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(.cloud)
    }

    private func field(_ name: LocalizedStringKey, _ which: Field, @ViewBuilder _ input: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(name).font(.ui(.subheadline, .semibold)).accessibilityHidden(true)
            input()
                .padding(.leading, 14)
                .frame(minHeight: 50)
                .background(.cloud, in: .rect(cornerRadius: Look.small))
                .overlay { RoundedRectangle(cornerRadius: Look.small).strokeBorder(focus == which ? Color.violetText : .muted.opacity(0.5), lineWidth: focus == which ? 2 : 1) }
                .contentShape(.rect)
                .onTapGesture { focus = which }
        }
    }

    private func signIn() async {
        guard !busy, !email.isEmpty, !password.isEmpty else { return }
        busy = true
        problem = nil
        do {
            try await model.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password)
        } catch {
            problem = Problem(error).words
            AccessibilityNotification.Announcement(problem ?? "").post()
        }
        busy = false
    }
}
