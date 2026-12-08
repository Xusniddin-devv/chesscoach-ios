import SwiftUI
import SwiftData
import StoreKit
import UIKit
import ChessCore

/// Settings: play defaults, feedback, Coach Pro, about (licenses, source), data.
/// Pushed from Profile's gear (inside Profile's navigation stack).
/// Premoves are not offered: Play has no premove support yet (spec lists the toggle).
struct SettingsView: View {
    @Environment(Entitlements.self) private var entitlements
    @Environment(\.modelContext) private var context
    @Environment(EngineHub.self) private var hub
    @Environment(BackgroundAnalysis.self) private var analysis: BackgroundAnalysis?

    @AppStorage(Pref.sound) private var sound = Pref.Default.sound
    @AppStorage(Pref.haptics) private var haptics = Pref.Default.haptics
    @AppStorage(Pref.voice) private var voice = Pref.Default.voice
    @AppStorage(Pref.coordinates) private var coordinates = Pref.Default.coordinates
    /// Only set once the player picks one; until then the level decides (`EngineHub.wording`).
    @AppStorage(Pref.wording) private var explicitWording: Pref.Wording?
    @AppStorage(Pref.defaultMode) private var defaultMode = Pref.Default.defaultMode
    @AppStorage(Pref.autoSync) private var autoSync = Pref.Default.autoSync
    @AppStorage(Pref.holiday) private var holiday = Pref.Default.holiday
    @AppStorage(Pref.characters) private var characterPieces = Pref.Default.characters
    @Query(sort: \UserProfile.updated, order: .reverse) private var profiles: [UserProfile]

    @State private var showingPaywall = false
    @State private var restoring = false
    @State private var restoreNote: String?
    @State private var confirmingReset = false
    @State private var resetFailed = false
    @State private var importing = false
    @State private var confirmingUnlink = false
    @State private var showingLicenses = false
    @State private var showingProPage = false
    @State private var copiedSupportID = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: DS.Spacing.l) {
                games
                play
                board
                feedback
                pro
                about
                data
            }
            .padding(.horizontal, DS.Spacing.m)
            .padding(.top, DS.Spacing.s)
            .padding(.bottom, DS.Spacing.xl)
        }
        .background(DS.Color.background)
        .navigationTitle("Settings")
        .paywall(isPresented: $showingPaywall)
        #if DEBUG
        .task {
            switch UserDefaults.standard.string(forKey: "debugOpen") {
            case "paywall": showingPaywall = true
            case "licenses": showingLicenses = true
            case "pro": showingProPage = true
            default: break
            }
        }
        #endif
        .navigationDestination(isPresented: $showingLicenses) { LicensesView() }
        .navigationDestination(isPresented: $showingProPage) { ProPage() }
        .fullScreenCover(isPresented: $importing) {
            OnboardingFlow(reimport: true) { importing = false }
        }
        .confirmationDialog(unlinkTitle, isPresented: $confirmingUnlink, titleVisibility: .visible) {
            Button("Unlink", role: .destructive) { GameAutoSync.unlink(in: context) }
        } message: {
            Text("New games stop syncing. The games already here, and your rating, stay.")
        }
        .confirmationDialog("Delete all games and settings?", isPresented: $confirmingReset, titleVisibility: .visible) {
            Button("Delete everything", role: .destructive, action: reset)
        } message: {
            Text("Your games, progress and settings on this iPhone and in iCloud are removed. Coach Pro stays.")
        }
    }

    // MARK: Sections

    /// The linked chess.com / Lichess account (onboarding's pick), when there is one.
    private var linked: UserProfile? {
        profiles.first.flatMap { $0.importPlatform != nil && !$0.username.isEmpty ? $0 : nil }
    }

    private var unlinkTitle: String {
        guard let linked, let platform = linked.importPlatform else { return String(localized: "Unlink account?") }
        return String(localized: "Unlink \(linked.username) on \(platform.title)?", comment: "Username, then chess.com or Lichess")
    }

    private var gamesFooter: String {
        guard let platform = linked?.importPlatform else {
            return String(localized: "Reads your latest 20 chess.com or Lichess games and builds a new week of training.")
        }
        return entitlements.isPro && autoSync
            ? String(localized: "New \(platform.title) games arrive on their own and are analysed in the background. Pull down on Home to check now. Only your public username is sent.")
            : String(localized: "Change account reads the latest 20 games of another chess.com or Lichess account.")
    }

    private var games: some View {
        SettingsGroup(String(localized: "Your games"), footer: gamesFooter) {
            if let linked, let platform = linked.importPlatform {
                SettingsRow(String(localized: "Linked account"), detail: "\(platform.title) · \(linked.username)")
                ProGate(.autoSync) {
                    SettingsToggle(String(localized: "Auto-sync games"), isOn: $autoSync)
                } locked: {
                    UpgradeButton(.autoSync) { SettingsLinkLabel(title: String(localized: "Auto-sync games"), value: proBadge) }
                }
            }
            // The first import (onboarding) is free; importing again is Pro.
            let title = linked == nil ? String(localized: "Import games") : String(localized: "Change account")
            ProGate(.gameImport) {
                Button { importing = true } label: { SettingsLinkLabel(title: title) }
                    .buttonStyle(.plain)
            } locked: {
                UpgradeButton(.gameImport) { SettingsLinkLabel(title: title, value: proBadge) }
            }
            if linked != nil {
                Button { confirmingUnlink = true } label: {
                    SettingsLinkLabel(title: String(localized: "Unlink account"), kind: .action, color: DS.Color.textSecondary)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var play: some View {
        SettingsGroup(String(localized: "Play")) {
            SettingsRow(String(localized: "Default mode")) {
                Picker("Default mode", selection: $defaultMode) {
                    Text("Training").tag(PlayMode.training)
                    Text("Silent").tag(PlayMode.silent)
                }
                .pickerStyle(.segmented)
                .frame(width: 176)
                .labelsHidden()
            }
            SettingsRow(String(localized: "Show moves as")) {
                Picker("Show moves as", selection: wording) {
                    ForEach(Pref.Wording.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .frame(width: 176)
                .labelsHidden()
            }
        }
    }

    private var board: some View {
        SettingsGroup(String(localized: "Look", comment: "Settings group: board style, pieces, decorations")) {
            BoardLookPicker()
            SettingsToggle(String(localized: "Character pieces", comment: "Settings switch: pieces drawn as cartoon characters"), isOn: $characterPieces)
            SettingsToggle(String(localized: "Board coordinates"), isOn: $coordinates)
            if Holiday.isSeason() {
                SettingsToggle(String(localized: "Snow and holiday hat", comment: "Settings: New Year decorations (snow on screens, Santa hat on the coach)"), isOn: $holiday)
            }
        }
    }

    /// The picker shows what the coach uses now: the player's choice, else the level's.
    private var wording: Binding<Pref.Wording> {
        Binding {
            explicitWording ?? (hub.wording == .words ? .words : .notation)
        } set: { explicitWording = $0 }
    }

    private var feedback: some View {
        SettingsGroup(String(localized: "Feedback"),
                      footer: String(localized: "Hold the mic in a game and say a move, like “knight to f3”. Speech is recognised on this iPhone and never leaves it.",
                                     comment: "Keep the example move in English: voice moves are recognised in English only.")) {
            SettingsToggle(String(localized: "Sounds"), isOn: $sound)
            SettingsToggle(String(localized: "Haptics"), isOn: $haptics)
            SettingsToggle(String(localized: "Voice moves"), isOn: $voice)
        }
    }

    private var pro: some View {
        SettingsGroup(String(localized: "Coach Pro"), footer: restoreNote) {
            if entitlements.isPro {
                // The plan, renewal, Apple's sheet and the lifetime offer live on their own page.
                NavigationLink { ProPage() } label: {
                    SettingsLinkLabel(title: String(localized: "Coach Pro"), value: String(localized: "Active", comment: "Subscription status"))
                }
                .buttonStyle(.plain)
            } else {
                Button { showingPaywall = true } label: {
                    SettingsLinkLabel(title: String(localized: "Get Coach Pro"), kind: .push, color: DS.Color.accent)
                }
                .buttonStyle(.plain)
            }
            Button(action: restore) {
                SettingsLinkLabel(title: restoring ? String(localized: "Restoring…") : String(localized: "Restore purchases"), kind: .action)
            }
            .buttonStyle(.plain)
            .disabled(restoring)
        }
    }

    private var about: some View {
        SettingsGroup(String(localized: "About"), footer: String(localized: "Chess Coach is free software (GPLv3). Powered by Stockfish.")) {
            // iOS shows the per-app language picker on the app's page in Settings.
            Button {
                if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
            } label: {
                SettingsLinkLabel(title: String(localized: "Language"), value: Self.appLanguage, kind: .external)
            }
            .buttonStyle(.plain)
            NavigationLink { LicensesView() } label: { SettingsLinkLabel(title: String(localized: "Licenses")) }
                .buttonStyle(.plain)
            Link(destination: AppInfo.sourceURL) { SettingsLinkLabel(title: String(localized: "Source code"), kind: .external) }
                .buttonStyle(.plain)
            SettingsRow(String(localized: "Version")) {
                Text(AppInfo.version)
                    .font(DS.Font.body.monospacedDigit())
                    .foregroundStyle(DS.Color.textSecondary)
            }
            // Support sends this to grant Coach Pro by hand (e.g. when the App Store rejects the card).
            if let id = entitlements.supportID {
                Button { copySupportID(id) } label: {
                    SettingsLinkLabel(title: String(localized: "Support ID"),
                                      value: copiedSupportID ? String(localized: "Copied") : String(id.suffix(8)),
                                      kind: .action)
                }
                .buttonStyle(.plain)
                .accessibilityHint(String(localized: "Copies the ID to send to support"))
            }
        }
    }

    private var data: some View {
        SettingsGroup(footer: resetFailed ? String(localized: "Couldn't delete everything. Try again.") : nil) {
            Button { confirmingReset = true } label: {
                SettingsLinkLabel(title: String(localized: "Reset all data"), kind: .action, color: DS.Color.danger)
            }
            .buttonStyle(.plain)
        }
    }

    /// The "Pro" value on rows that open the paywall.
    private var proBadge: String { String(localized: "Pro", comment: "Value on a settings row: the feature needs Coach Pro") }

    /// The language the app runs in, named in that language ("English", "Español").
    static var appLanguage: String {
        let code = Bundle.main.preferredLocalizations.first ?? "en"
        let locale = Locale(identifier: code)
        guard let name = locale.localizedString(forLanguageCode: code) else { return code }
        return name.prefix(1).uppercased(with: locale) + name.dropFirst()
    }

    // MARK: Actions

    private func restore() {
        restoring = true
        restoreNote = nil
        Task {
            do {
                let pro = try await entitlements.restore()
                restoreNote = MembershipCopy.restoreNote(proAfterRestore: pro)
            } catch {
                restoreNote = String(localized: "Couldn't reach the App Store. Try again in a moment.")
            }
            restoring = false
        }
    }

    private func copySupportID(_ id: String) {
        UIPasteboard.general.string = id
        copiedSupportID = true
        Task {
            try? await Task.sleep(for: .seconds(2))
            copiedSupportID = false
        }
    }

    private func reset() {
        // Queued background analyses would only search games that are about to go.
        analysis?.stopAll()
        do {
            try DataReset.run(in: context)
            resetFailed = false
        } catch {
            resetFailed = true
        }
    }
}

/// "Reset all data": every stored model and every preference. Purchases are the App Store's
/// and stay. Every model in `ModelStore.models`.
enum DataReset {
    static let models: [any PersistentModel.Type] = ModelStore.models

    @MainActor
    static func run(in context: ModelContext) throws {
        for model in models { try context.delete(model: model) }
        try context.save()
        for key in Pref.all { UserDefaults.standard.removeObject(forKey: key) }
    }
}
