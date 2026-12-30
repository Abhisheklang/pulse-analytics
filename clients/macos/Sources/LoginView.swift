import SwiftUI
struct LoginView: View {
    @ObservedObject var vm: PulseViewModel
    private var canSignIn: Bool { !vm.isLoading && !vm.serverURL.trimmingCharacters(in: .whitespaces).isEmpty && !vm.username.trimmingCharacters(in: .whitespaces).isEmpty && !vm.password.isEmpty }
    var body: some View {
        ZStack {
            Color(nsColor: .windowBackgroundColor).ignoresSafeArea()
            ScrollView {
                VStack(spacing: 24) {
                    VStack(spacing: 16) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.pulseIndigo).frame(width: 56, height: 56)
                            Image(systemName: "waveform.path.ecg").font(.title2).foregroundStyle(.white)
                        }
                        Text("Pulse Analytics").font(.largeTitle.weight(.bold))
                        Text("Self-hosted, cookie-free web analytics").font(.subheadline).foregroundStyle(.secondary)
                    }
                    VStack(alignment: .leading, spacing: 16) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Server URL").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            TextField("https://analytics.example.com", text: $vm.serverURL).textFieldStyle(.roundedBorder).frame(maxWidth: .infinity)
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Username").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            TextField("admin", text: $vm.username).textFieldStyle(.roundedBorder).frame(maxWidth: .infinity)
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Password").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                            SecureField("Password", text: $vm.password).textFieldStyle(.roundedBorder).frame(maxWidth: .infinity)
                        }
                        if let error = vm.errorMessage, !error.isEmpty {
                            HStack(alignment: .top, spacing: 8) {
                                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.red)
                                Text(error).font(.caption).foregroundStyle(.red)
                            }.padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Color.red.opacity(0.1)).clipShape(RoundedRectangle(cornerRadius: 8)).overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.red.opacity(0.25)))
                        }
                        Button { Task { await vm.signIn() } } label: {
                            HStack { if vm.isLoading { ProgressView().controlSize(.small) }; Text("Sign In") }.frame(maxWidth: .infinity)
                        }.buttonStyle(.borderedProminent).tint(Color.pulseIndigo).disabled(!canSignIn)
                    }
                    .padding(28).frame(width: 420).background(Color(nsColor: .controlBackgroundColor)).clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.primary.opacity(0.08))).shadow(color: .black.opacity(0.05), radius: 8, x: 0, y: 4)
                    VStack(spacing: 4) {
                        Text("Powered by Pulse Analytics").font(.caption).foregroundStyle(.secondary)
                        Link("github.com/Abhisheklang/pulse-analytics", destination: URL(string: "https://github.com/Abhisheklang/pulse-analytics") ?? URL(string: "https://example.com")!).font(.caption)
                    }
                }.padding(24).frame(maxWidth: .infinity)
            }
        }
    }
}
