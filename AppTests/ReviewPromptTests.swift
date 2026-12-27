import Testing
import Foundation
@testable import ChessCoach

struct ReviewPromptTests {
    private final class Clock: @unchecked Sendable { var t = Date(timeIntervalSince1970: 1_800_000_000) }

    private func prompt(_ clock: Clock, version: String = "1.5", suite: String = UUID().uuidString) -> ReviewPrompt {
        ReviewPrompt(defaults: UserDefaults(suiteName: suite)!, version: version, now: { clock.t })
    }

    private let day: TimeInterval = 24 * 3600

    @Test func asksAfterThreeMomentsOverTwoDays() {
        let clock = Clock(); let p = prompt(clock)
        #expect(!p.record(.wonGame))
        #expect(!p.record(.puzzleRun))
        #expect(!p.record(.wonGame))          // three moments, but all on day one
        clock.t += 2 * day
        #expect(p.record(.wonGame))
    }

    @Test func asksOncePerVersion() {
        let clock = Clock(); let suite = UUID().uuidString; let p = prompt(clock, suite: suite)
        for _ in 0..<3 { _ = p.record(.wonGame) }
        clock.t += 2 * day
        #expect(p.record(.wonGame))
        #expect(!p.record(.wonGame))
        clock.t += 200 * day
        #expect(!p.record(.wonGame))          // same version, even months later
        #expect(prompt(clock, version: "1.6", suite: suite).record(.wonGame))
    }

    @Test func waitsFourMonthsBetweenAsksAcrossVersions() {
        let clock = Clock(); let suite = UUID().uuidString
        let p = prompt(clock, suite: suite)
        for _ in 0..<3 { _ = p.record(.wonGame) }
        clock.t += 2 * day
        #expect(p.record(.wonGame))
        clock.t += 30 * day
        #expect(!prompt(clock, version: "1.6", suite: suite).record(.wonGame))
        clock.t += 100 * day
        #expect(prompt(clock, version: "1.6", suite: suite).record(.wonGame))
    }

    @Test func dailyPlanCountsOnceADay() {
        let clock = Clock(); let p = prompt(clock)
        _ = p.record(.planDone)
        _ = p.record(.planDone)               // same day: not counted
        _ = p.record(.planDone)
        clock.t += 2 * day
        #expect(!p.record(.planDone))         // only the second moment
        #expect(p.record(.wonGame))           // the third
    }
}
