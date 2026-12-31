import Foundation
import StoreKit
import SwiftUI

/// When to ask for an App Store rating (owner, 2026-12-28: 1.4 had no ratings and never asked;
/// the plan is in docs/store/listing-1.5/ASO.md).
///
/// Only after a good moment: a win against a bot, the day's plan finished, or three puzzles
/// solved in one session. It asks at the second good moment, the same day if it comes to that,
/// at most once per app version and 120 days apart. The daily plan counts once a day.
/// Apple adds its own cap (three prompts a year) and may show nothing at all, so a `true` here is
/// a request, not a promise.
///
/// 1.5 waited for three moments over two days. Under the hard paywall only buyers and people
/// from before 1.2 get this far, and most play on day one only, so 1.5.1 asks sooner (owner,
/// 2026-12-31: every store still showed 0 or 1 ratings).
struct ReviewPrompt {
    enum Moment: String { case wonGame, planDone, puzzleRun }

    static let neededMoments = 2
    static let minGap: TimeInterval = 120 * 24 * 3600
    /// Puzzles solved in one session that count as a good moment.
    static let puzzleRun = 3

    let defaults: UserDefaults
    let version: String
    var now: () -> Date = Date.init

    static var standard: ReviewPrompt {
        ReviewPrompt(defaults: .standard, version: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")
    }

    private enum Key {
        static let count = "reviewPrompt.moments"
        static let lastAsk = "reviewPrompt.lastAsk"
        static let lastVersion = "reviewPrompt.lastVersion"
        static let planDay = "reviewPrompt.planDay"
    }

    /// Records a good moment. True when this is the moment to ask; the ask is recorded then.
    func record(_ moment: Moment) -> Bool {
        let t = now()
        if moment == .planDone {
            let day = Int(Calendar.current.startOfDay(for: t).timeIntervalSince1970)
            if defaults.object(forKey: Key.planDay) as? Int == day { return false }
            defaults.set(day, forKey: Key.planDay)
        }
        let count = defaults.integer(forKey: Key.count) + 1
        defaults.set(count, forKey: Key.count)

        guard count >= Self.neededMoments, defaults.string(forKey: Key.lastVersion) != version else { return false }
        if let last = defaults.object(forKey: Key.lastAsk) as? Date, t.timeIntervalSince(last) < Self.minGap { return false }
        defaults.set(t, forKey: Key.lastAsk)
        defaults.set(version, forKey: Key.lastVersion)
        return true
    }
}

extension RequestReviewAction {
    /// Records a good moment and, when it's time, asks for a rating a moment later, so the
    /// prompt doesn't land on top of the win, the solve or the screen that just opened.
    @MainActor func ifGoodMoment(_ moment: ReviewPrompt.Moment, after delay: Duration = .seconds(1.5)) {
        guard ReviewPrompt.standard.record(moment) else { return }
        Task { @MainActor in
            try? await Task.sleep(for: delay)
            self()
        }
    }
}
