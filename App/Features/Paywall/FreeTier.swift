import Foundation
import Observation
import OSLog
import StoreKit

/// Who keeps the free tier now that the hard paywall is on (owner, 2026-12-06): everyone who
/// first downloaded Chess Coach before 1.2, the first build with the hard paywall. They keep
/// the free tier with `ProGate` locks; only new installs end onboarding on a paywall with no X.
///
/// Two signals, either one is enough:
/// - **The App Store's app transaction** (`AppTransaction.originalAppVersion`, the build number
///   first downloaded). It follows the Apple Account, so a reinstall or a new iPhone keeps it.
/// - **A local mark** set on the first launch of 1.2 when this install had already onboarded,
///   for when the store can't answer (offline).
///
/// When the store fails and there's no mark, the user is let through (`.grandfathered`):
/// blocking someone who paid nothing yet is worse than missing one sale.
@MainActor @Observable
final class FreeTier {
    /// The last build without the hard paywall: 1.1 (6).
    nonisolated static let lastFreeBuild = 6
    /// Set once, on the first launch with this code, if onboarding had already finished.
    nonisolated static let legacyKey = "freeTier.onboardedBeforeHardPaywall"

    enum State: Equatable {
        /// The store hasn't answered yet.
        case unknown
        /// Downloaded before 1.2: the free tier stays.
        case grandfathered
        /// Downloaded on 1.2 or later: the hard paywall applies.
        case newUser
    }

    private(set) var state: State

    private static let log = Logger(subsystem: "uz.xq.chessc", category: "freeTier")
    @ObservationIgnored private let forced: State?
    @ObservationIgnored private var started = false

    /// - Parameter forced: pins the state (tests); DEBUG builds also read `-grandfathered YES|NO`.
    init(forced: State? = nil, defaults: UserDefaults = .standard) {
        var pinned = forced
        #if DEBUG
        if pinned == nil, defaults.object(forKey: "grandfathered") != nil {
            pinned = defaults.bool(forKey: "grandfathered") ? .grandfathered : .newUser
        }
        #endif
        self.forced = pinned
        if let pinned {
            state = pinned
        } else if defaults.bool(forKey: Self.legacyKey) {
            state = .grandfathered
        } else {
            state = .unknown
        }
    }

    /// Asks the App Store which build this Apple Account first downloaded. Once per launch.
    func start() async {
        guard forced == nil, state == .unknown, !started else { return }
        started = true
        do {
            let transaction: AppTransaction
            switch try await AppTransaction.shared {
            case .verified(let t): transaction = t
            // Unverified still names the build; the free tier is not worth defending here.
            case .unverified(let t, _): transaction = t
            }
            state = Self.isGrandfathered(originalBuild: transaction.originalAppVersion) ? .grandfathered : .newUser
            Self.log.info("original build \(transaction.originalAppVersion, privacy: .public) → \(String(describing: self.state), privacy: .public)")
        } catch {
            Self.log.error("app transaction failed: \(error.localizedDescription, privacy: .public); keeping the free tier")
            state = .grandfathered
        }
    }

    /// The build number first downloaded, as the App Store reports it in production. Sandbox
    /// and TestFlight report "1.0", which isn't a build number: a new user, so testers see the gate.
    nonisolated static func isGrandfathered(originalBuild: String) -> Bool {
        guard let build = Int(originalBuild.trimmingCharacters(in: .whitespaces)) else { return false }
        return build <= lastFreeBuild
    }

    /// Call at launch before anything sets `Pref.hasOnboarded`: an install that onboarded on
    /// 1.0 / 1.1 gets the mark; one that onboards later never does. Decided once.
    nonisolated static func markLegacyInstall(_ defaults: UserDefaults = .standard) {
        guard defaults.object(forKey: legacyKey) == nil else { return }
        defaults.set(defaults.bool(forKey: Pref.hasOnboarded), forKey: legacyKey)
    }
}
