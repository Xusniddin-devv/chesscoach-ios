import Foundation
import Testing
@testable import ChessCore

/// A port of the web's data/ratingHistory.test.ts.
@Suite struct RatingHistoryTests {
    private static func calendar(_ zone: String) -> Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: zone)!
        return c
    }

    private let utc = Self.calendar("UTC")

    private func at(_ day: String, _ hour: Int = 12) -> Date {
        ISO8601DateFormatter().date(from: "\(day)T\(String(format: "%02d", hour)):00:00Z")!
    }

    @Test func dayKeyIsTheLocalCalendarDay() {
        #expect(RatingHistory.day(at("2026-12-14", 23), calendar: utc) == "2026-12-14")
        #expect(RatingHistory.day(at("2026-12-14", 23), calendar: Self.calendar("Asia/Seoul")) == "2026-12-15")
    }

    @Test func nextSnapshotSkipsTheSameValueAndRounds() {
        let now = at("2026-12-14")
        #expect(RatingHistory.nextSnapshot(today: nil, rating: 1234.4, now: now, calendar: utc) == RatingSnapshot(day: "2026-12-14", rating: 1234, at: now))
        let row = RatingSnapshot(day: "2026-12-14", rating: 1234, at: now)
        #expect(RatingHistory.nextSnapshot(today: row, rating: 1234, now: now, calendar: utc) == nil)
        #expect(RatingHistory.nextSnapshot(today: row, rating: 1250, now: now, calendar: utc)?.rating == 1250)
        #expect(RatingHistory.nextSnapshot(today: nil, rating: 0, now: now, calendar: utc) == nil)
        #expect(RatingHistory.nextSnapshot(today: nil, rating: .nan, now: now, calendar: utc) == nil)
    }

    @Test func theFileKeepsOneRowPerDayWithTheLastValueAndAMissingFileReadsEmpty() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("rating-\(UUID().uuidString)/history.json")
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let store = RatingSnapshotStore(url: url)
        #expect(store.load().isEmpty)
        #expect(store.record(1200, now: at("2026-12-13", 9), calendar: utc))
        #expect(store.record(1210, now: at("2026-12-14", 9), calendar: utc))
        #expect(!store.record(1210, now: at("2026-12-14", 10), calendar: utc))
        #expect(store.record(1230, now: at("2026-12-14", 20), calendar: utc))
        #expect(store.load().map { [$0.day, String($0.rating)] } == [["2026-12-13", "1200"], ["2026-12-14", "1230"]])
        // A damaged file reads as empty and is replaced on the next write.
        try Data("{not json".utf8).write(to: url)
        #expect(store.load().isEmpty)
        #expect(store.record(1300, now: at("2026-12-15"), calendar: utc))
        #expect(store.load().count == 1)
    }

    @Test func platformPlayersUseTheirGameRatingsTheDaysLastWins() {
        let games = [
            HistoryGame(date: at("2026-12-01", 9), platformRating: 1500),
            HistoryGame(date: at("2026-12-01", 18), platformRating: 1512),
            HistoryGame(date: at("2026-12-03"), platformRating: 1490),
            HistoryGame(date: at("2026-12-04")),
        ]
        let points = RatingHistory.points(from: games, platform: true, calendar: utc)
        #expect(points.map(\.day) == ["2026-12-01", "2026-12-03"])
        #expect(points.map(\.rating) == [1512, 1490])
    }

    @Test func newPlayersGetTheEstimateOnceThreeGamesAreIn() {
        let win = RatedGame(botElo: 1000, outcome: .win, accuracy: nil)
        let loss = RatedGame(botElo: 1000, outcome: .loss, accuracy: nil)
        let games = [
            HistoryGame(date: at("2026-12-01", 9), rated: win),
            HistoryGame(date: at("2026-12-01", 10), rated: win),
            HistoryGame(date: at("2026-12-02"), rated: win),
            HistoryGame(date: at("2026-12-05"), rated: loss),
        ]
        let points = RatingHistory.points(from: games, platform: false, calendar: utc)
        #expect(points.map(\.day) == ["2026-12-02", "2026-12-05"])
        #expect(points[0].rating == 1180)
        #expect(points[1].rating < points[0].rating)
    }

    @Test func storedSnapshotsWinOverDerivedDays() {
        let derived = RatingHistory.points(from: [HistoryGame(date: at("2026-12-01"), platformRating: 1400),
                                                  HistoryGame(date: at("2026-12-02"), platformRating: 1410)], platform: true, calendar: utc)
        let merged = RatingHistory.merge(derived, stored: [RatingSnapshot(day: "2026-12-02", rating: 1420, at: at("2026-12-02")),
                                                           RatingSnapshot(day: "2026-12-04", rating: 1430, at: at("2026-12-04"))], calendar: utc)
        #expect(merged.map(\.day) == ["2026-12-01", "2026-12-02", "2026-12-04"])
        #expect(merged.map(\.rating) == [1400, 1420, 1430])
    }

    @Test func rangesCarryTheStartingRatingIn() {
        let points = RatingHistory.merge([], stored: [
            RatingSnapshot(day: "2026-08-01", rating: 1000, at: at("2026-08-01")),
            RatingSnapshot(day: "2026-11-01", rating: 1100, at: at("2026-11-01")),
            RatingSnapshot(day: "2026-12-10", rating: 1150, at: at("2026-12-10")),
        ], calendar: utc)
        let now = at("2026-12-14")
        #expect(RatingHistory.points(points, in: .all, now: now, calendar: utc).count == 3)
        let month = RatingHistory.points(points, in: .month, now: now, calendar: utc)
        #expect(month.map(\.day) == ["2026-11-14", "2026-12-10"])
        #expect(month.map(\.rating) == [1100, 1150])
        let three = RatingHistory.points(points, in: .quarter, now: now, calendar: utc)
        #expect(three.first?.day == "2026-09-14" && three.first?.rating == 1000)
        #expect(three.count == 3)
    }

    @Test func yTicksCoverTheData() {
        #expect(RatingHistory.yTicks(min: 1180, max: 1220) == [1180, 1190, 1200, 1210, 1220])
        #expect(RatingHistory.yTicks(min: 1200, max: 1200) == [1200, 1210, 1220])
        #expect(RatingHistory.yTicks(min: 980, max: 1262) == [900, 1000, 1100, 1200, 1300])
        let wide = RatingHistory.yTicks(min: 800, max: 1450)
        #expect(wide.count <= 5 && wide[0] <= 800 && wide.last! >= 1450)
    }
}
