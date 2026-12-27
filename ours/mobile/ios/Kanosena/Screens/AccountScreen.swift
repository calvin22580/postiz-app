import SwiftUI

struct AccountScreen: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var leaving = false

    var body: some View {
        NavigationStack {
            List {
                Section("Business") {
                    ForEach(model.businesses) { business in
                        Button {
                            dismiss()
                            Task { await model.switch(to: business) }
                        } label: {
                            HStack {
                                Text(business.name).foregroundStyle(.ink)
                                Spacer()
                                if business.id == model.business?.id { Image(systemName: "checkmark").accessibilityHidden(true) }
                            }
                        }
                        .accessibilityAddTraits(business.id == model.business?.id ? .isSelected : [])
                    }
                }
                Section {
                    Button("Sign out", role: .destructive) { leaving = true }
                        .confirmationDialog("Sign out of Kanosena?", isPresented: $leaving, titleVisibility: .visible) {
                            Button("Sign out", role: .destructive) { model.signOut() }
                        }
                } footer: { if let email = model.email { Text("Signed in as \(email)") } }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
