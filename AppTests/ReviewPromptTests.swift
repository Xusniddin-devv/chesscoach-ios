import Testing
import Foundation
@testable import ChessCoach

struct ReviewPromptTests {
    private final class Clock: @unchecked Sendable { var t = Date(timeIntervalSince1970: 1_800_000_000) }

    private func prompt(_ clock: Clock, version: String = "1.5.1", suite: String = UUID().uuidString) -> ReviewPrompt {
        ReviewPrompt(defaults: UserDefaults(suiteName: suite)!, version: version, now: { clock.t })
    }

    private let day: TimeInterval = 24 * 3600

    @Test func asksAtTheSecondGoodMomentEvenOnDayOne() {
        let clock = Clock(); let p = prompt(clock)
        #expect(!p.record(.wonGame))          // the first good moment never asks
        #expect(p.record(.puzzleRun))         // the second does, the same day
    }

    @Test func asksOncePerVersion() {
        let clock = Clock(); let suite = UUID().uuidString; let p = prompt(clock, suite: suite)
        #expect(!p.record(.wonGame))
        #expect(p.record(.wonGame))
        #expect(!p.record(.wonGame))
        clock.t += 200 * day
        #expect(!p.record(.wonGame))          // same version, even months later
        #expect(prompt(clock, version: "1.6", suite: suite).record(.wonGame))
    }

    @Test func waitsFourMonthsBetweenAsksAcrossVersions() {
        let clock = Clock(); let suite = UUID().uuidString
        let p = prompt(clock, suite: suite)
        _ = p.record(.wonGame)
        #expect(p.record(.wonGame))
        clock.t += 30 * day
        #expect(!prompt(clock, version: "1.6", suite: suite).record(.wonGame))
        clock.t += 100 * day
        #expect(prompt(clock, version: "1.6", suite: suite).record(.wonGame))
    }

    @Test func dailyPlanCountsOnceADay() {
        let clock = Clock(); let p = prompt(clock)
        #expect(!p.record(.planDone))
        #expect(!p.record(.planDone))         // same day: not counted, so still one moment
        #expect(p.record(.wonGame))           // the second
    }

    /// Someone asked on 1.5 under the old rule is not asked again by the update.
    @Test func anAskOnTheLastVersionStillHoldsBackTheNextOne() {
        let clock = Clock(); let suite = UUID().uuidString
        let old = prompt(clock, version: "1.5", suite: suite)
        _ = old.record(.wonGame)
        #expect(old.record(.wonGame))
        clock.t += 3 * day
        #expect(!prompt(clock, suite: suite).record(.wonGame))
    }
}
