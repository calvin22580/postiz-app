import SwiftUI

struct MainView: View {
    @Environment(AppModel.self) private var model
    @State private var account = false

    var body: some View {
        NavigationStack {
            ScrollView {
                Nothing(title: "Signed in", text: "Home comes next.", symbol: "checkmark.circle")
            }
            .background(.cloud)
            .navigationTitle(model.business?.name ?? "")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { account = true } label: { Image(systemName: "person.crop.circle") }.accessibilityLabel("Account")
                }
            }
            .sheet(isPresented: $account) { AccountScreen() }
        }
    }
}
