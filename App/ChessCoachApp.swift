import SwiftUI
import SwiftData
import BackgroundTasks

@main
struct ChessCoachApp: App {
    @State private var hub = EngineHub()
    // Pro status + CloudKit-or-local store
    @State private var entitlements = Entitlements()
    @State private var analysis = BackgroundAnalysis()
    @State private var autoSync = GameAutoSync()
    /// Users from before 1.2 keep the free tier under the hard paywall.
    @State private var freeTier: FreeTier
    @Environment(\.scenePhase) private var scenePhase
    private let container = ModelStore.makeContainer()

    init() {
        // Before anything reads or sets onboarding: did this install onboard on 1.0 / 1.1?
        FreeTier.markLegacyInstall()
        _freeTier = State(initialValue: FreeTier())
    }

    var body: some Scene {
        WindowGroup {
            Group {
                // As the unit tests' host the app shows nothing: tests host their own roots on
                // in-memory containers, and a second live root's @Query (the launch gate, the
                // onboarding) would observe their saves.
                if Self.isTestHost { Color.clear } else { RootTabView() }
            }
                .environment(hub)
                .environment(entitlements)
                .environment(analysis)
                .environment(autoSync)
                .environment(freeTier)
                // Pro status on its own task: the launch gate stays blank until it answers, so it
                // must not wait for the engine to load its nets (seconds on a cold start).
                .task { await entitlements.start() }
                // Redemption Links from a web purchase (Entitlements.handle).
                .onOpenURL { entitlements.handle($0) }
                .alert(redemptionTitle, isPresented: redemptionShown) {
                    Button(String(localized: "OK")) { entitlements.dismissRedemption() }
                } message: {
                    Text(redemptionMessage)
                }
                .task { await freeTier.start() }
                .task {
                    // Bot strength: last downloaded numbers now, a fresh copy in the background.
                    BotTuningSync.applyCached()
                    if !Self.isTestHost { await BotTuningSync.refresh() }
                }
                .task {
                    await hub.configure()
                    analysis.attach(container.mainContext)
                    if UserDefaults.standard.bool(forKey: Pref.hasOnboarded) { analysis.resumeStoredWork() }
#if DEBUG
                    if ProcessInfo.processInfo.arguments.contains("-engineBenchmark") {
                        await EngineBenchmark.runHeadless()
                    }
#endif
                }
        }
        .modelContainer(container)
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { Self.scheduleBackgroundSync() }
        }
        // Auto-sync while the app is in the background: games are saved now and analysed on
        // the next launch (`resumeStoredWork`). iOS decides when this runs.
        .backgroundTask(.appRefresh(GameAutoSync.backgroundTaskID)) {
            Self.scheduleBackgroundSync()
            await syncInBackground()
        }
    }

    // MARK: Web purchase redemption

    private var redemptionShown: Binding<Bool> {
        Binding { entitlements.redemption != nil } set: { if !$0 { entitlements.dismissRedemption() } }
    }

    private var redemptionTitle: String {
        entitlements.redemption == .unlocked
            ? String(localized: "Coach Pro is on")
            : String(localized: "Couldn't unlock Coach Pro")
    }

    private var redemptionMessage: String {
        switch entitlements.redemption {
        case .unlocked, nil:
            String(localized: "Thanks for your purchase. Everything in Coach Pro is open on this iPhone.")
        case .invalid:
            String(localized: "This link isn't valid. Open the newest link from your receipt email.")
        case .otherUser:
            String(localized: "This purchase is already in use on another install. Write to us if that wasn't you.")
        case .expired(let email):
            String(localized: "This link has expired. We've sent a new one to \(email).", comment: "An obfuscated email address, like j***@gmail.com")
        case .failed(let reason):
            reason
        }
    }

    @MainActor
    private func syncInBackground() async {
        guard UserDefaults.standard.bool(forKey: Pref.hasOnboarded) else { return }
        await autoSync.sync(in: container.mainContext, analysis: nil, isPro: entitlements.isPro, trigger: .background)
    }

    /// Asks iOS for the next background refresh (fails quietly where unsupported, like the Simulator).
    nonisolated static func scheduleBackgroundSync() {
        let request = BGAppRefreshTaskRequest(identifier: GameAutoSync.backgroundTaskID)
        request.earliestBeginDate = Date(timeIntervalSinceNow: GameAutoSync.backgroundInterval)
        try? BGTaskScheduler.shared.submit(request)
    }

    private static let isTestHost = ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
}
