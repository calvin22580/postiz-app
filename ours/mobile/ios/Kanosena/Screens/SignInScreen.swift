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
        if let ticket = model.ticket { CodeStep(ticket: ticket, problem: $problem) } else { form }
    }

    private var form: some View {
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
                    if let problem { WrongLabel(words: problem) }
                    Button("Sign in") { Task { await signIn() } }
                        .buttonStyle(.main(busy: busy))
                        .disabled(busy || email.isEmpty || password.isEmpty)
                }
                .card()

                VStack(alignment: .leading, spacing: 4) {
                    Text("Use the account you made on kanosena.com.").foregroundStyle(.muted)
                    Link("Forgotten your password?", destination: Site.website.appending(path: "auth/forgot"))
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

    private func field(_ name: LocalizedStringKey, _ which: Field, @ViewBuilder _ input: @escaping () -> some View) -> some View {
        SignInField(name: name, isFocused: focus == which, onTap: { focus = which }, input: input)
    }

    private func signIn() async {
        guard !busy, !email.isEmpty, !password.isEmpty else { return }
        busy = true
        problem = nil
        do {
            try await model.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password)
            // it was right, so it isn't needed again
            password = ""
        } catch {
            problem = Problem(error).words
            AccessibilityNotification.Announcement(problem ?? "").post()
        }
        busy = false
    }
}

/// The second step, for someone who has two-step login on.
private struct CodeStep: View {
    @Environment(AppModel.self) private var model
    let ticket: Ticket
    @Binding var problem: String?
    @State private var code = ""
    @State private var recovery = false
    @State private var busy = false
    /// Each kind of code has a field of its own: one that goes takes only its own focus with it.
    @FocusState private var focused: Kind?
    private enum Kind { case app, recovery }
    private var kind: Kind { recovery ? .recovery : .app }

    var body: some View { ScrollViewReader { page in screen(page) } }

    private func screen(_ page: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image(.mark).resizable().frame(width: 64, height: 64).rotationEffect(.degrees(-6)).accessibilityLabel("Kanosena")
                Text(recovery ? "Enter a recovery code" : "Enter your code").font(.display(30)).accessibilityAddTraits(.isHeader)
                Text(recovery ? "Type one of the codes you saved when you turned on two-step login. Each one works once." : "Open your authenticator app and type the 6-digit code for Kanosena.")
                    .font(.ui(.callout)).foregroundStyle(.muted)
                if let offAt = ticket.offAt {
                    Label("Two-step login is due to turn off on \(When().exact(offAt)). If you sign in with a code, it stays on.", systemImage: "info.circle").font(.ui(.callout))
                }

                VStack(alignment: .leading, spacing: 16) {
                    SignInField(name: recovery ? "Recovery code" : "Code", isFocused: focused != nil, onTap: { focused = kind }) {
                        TextField("", text: $code)
                            .textContentType(recovery ? nil : .oneTimeCode)
                            .keyboardType(recovery ? .asciiCapable : .numberPad)
                            .textInputAutocapitalization(recovery ? .characters : .never).autocorrectionDisabled()
                            .submitLabel(.go).focused($focused, equals: kind)
                            .onSubmit { Task { await send() } }
                            .accessibilityLabel(recovery ? "Recovery code" : "Code")
                            // another field, so that the keyboard changes with it
                            .id(recovery)
                    }
                    if let problem { WrongLabel(words: problem).id("wrong") }
                    Button("Sign in") { Task { await send() } }
                        .buttonStyle(.main(busy: busy))
                        .disabled(busy || code.isBlank)
                }
                .card()

                VStack(alignment: .leading, spacing: 4) {
                    Button(recovery ? "Use my authenticator app" : "Use a recovery code") {
                        recovery.toggle()
                        code = ""
                        problem = nil
                    }
                    Link("I’ve lost my phone and my codes", destination: Site.website.appending(path: "auth/login"))
                    Button("Back to sign in") {
                        problem = nil
                        model.ticket = nil
                    }
                }
                .buttonStyle(.words).font(.ui(.callout))
            }
            .padding(.horizontal, 20).padding(.vertical, 40)
            .frame(maxWidth: 520).frame(maxWidth: .infinity)
        }
        // large words can be under the keyboard
        .onChange(of: problem) { if problem != nil { withAnimation { page.scrollTo("wrong", anchor: .bottom) } } }
        .scrollDismissesKeyboard(.interactively)
        .background(.cloud)
        .onAppear { focused = .app }
        .onChange(of: recovery) { focused = kind }
        .onChange(of: code) {
            // a recovery code can begin with digits too, so that one waits for the button
            if !recovery, Ticket.isAppCode(code) { Task { await send() } }
        }
    }

    private func send() async {
        guard !busy, !code.isBlank else { return }
        busy = true
        problem = nil
        do {
            try await model.signIn(code: code)
        } catch {
            let found = Problem(error)
            // when nobody could look at it, the same one can go again
            if found != .offline, found != .unavailable { code = "" }
            problem = found.words
            AccessibilityNotification.Announcement(found.words).post()
        }
        busy = false
    }
}

private struct WrongLabel: View {
    let words: String
    var body: some View { Label(words, systemImage: "exclamationmark.circle").font(.ui(.callout, .medium)).foregroundStyle(.problem) }
}

private struct SignInField<Input: View>: View {
    let name: LocalizedStringKey
    let isFocused: Bool
    let onTap: () -> Void
    @ViewBuilder let input: () -> Input

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(name).font(.ui(.subheadline, .semibold)).accessibilityHidden(true)
            input()
                .padding(.leading, 14)
                .frame(minHeight: 50)
                .background(.cloud, in: .rect(cornerRadius: Look.small))
                .overlay { RoundedRectangle(cornerRadius: Look.small).strokeBorder(isFocused ? Color.violetText : .muted.opacity(0.5), lineWidth: isFocused ? 2 : 1) }
                .contentShape(.rect)
                .onTapGesture(perform: onTap)
        }
    }
}
