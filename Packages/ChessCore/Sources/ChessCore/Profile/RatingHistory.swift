import Foundation

// The rating over time for the chart on You (the web's data/ratingHistory.ts). Only the current
// rating is kept elsewhere, so the rating shown is stored once a day (the day's last value) in a
// small JSON file, and the days before the first snapshot are filled from the games already
// saved: an imported player's chess.com / Lichess rating as it was in each game, or for a new
// player the app's own estimate as it stood at the end of each day with a finished game.
//
// The file lives beside the app's data, outside the CloudKit-mirrored store on purpose: a new
// SwiftData model would need a CloudKit schema deploy, and a lost file only loses the days the
// games can't rebuild.

public struct RatingPoint: Sendable, Equatable, Identifiable {
    /// Local day, YYYY-MM-DD.
    public var day: String
    /// The day's start (the chart's x).
    public var date: Date
    public var rating: Int

    public var id: String { day }

    public init(day: String, date: Date, rating: Int) {
        self.day = day
        self.date = date
        self.rating = rating
    }
}

public struct RatingSnapshot: Codable, Sendable, Equatable {
    public var day: String
    public var rating: Int
    public var at: Date

    public init(day: String, rating: Int, at: Date) {
        self.day = day
        self.rating = rating
        self.at = at
    }
}

public enum RatingRange: String, CaseIterable, Sendable {
    case month = "1M", quarter = "3M", all = "All"
}

/// A finished game as the history sees it.
public struct HistoryGame: Sendable {
    public var date: Date
    /// Imported from chess.com / Lichess: the player's rating in that game.
    public var platformRating: Int?
    /// For the app's own estimate (bot games and imported ones alike).
    public var rated: RatedGame?

    public init(date: Date, platformRating: Int? = nil, rated: RatedGame? = nil) {
        self.date = date
        self.platformRating = platformRating
        self.rated = rated
    }
}

public enum RatingHistory {
    /// Local day as YYYY-MM-DD.
    public static func day(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func start(of day: String, calendar: Calendar) -> Date {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return .distantPast }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) ?? .distantPast
    }

    /// One point per day with games. `platform`: the imported player's ratings in their games
    /// (the day's last game). Otherwise the app's estimate after each day (needs 3 games, like
    /// the rating).
    public static func points(from games: [HistoryGame], platform: Bool, calendar: Calendar = .current) -> [RatingPoint] {
        var byDay: [String: Int] = [:]
        let sorted = games.sorted { $0.date < $1.date }
        if platform {
            for g in sorted {
                if let r = g.platformRating, r > 0 { byDay[day(g.date, calendar: calendar)] = r }
            }
        } else {
            var newestFirst: [RatedGame] = []
            for (i, g) in sorted.enumerated() {
                if let rated = g.rated { newestFirst.insert(rated, at: 0) }
                let d = day(g.date, calendar: calendar)
                let lastOfDay = i == sorted.count - 1 || day(sorted[i + 1].date, calendar: calendar) != d
                guard lastOfDay else { continue }
                if let estimate = estimateRating(newestFirst) { byDay[d] = estimate }
            }
        }
        return byDay.map { RatingPoint(day: $0.key, date: start(of: $0.key, calendar: calendar), rating: $0.value) }
            .sorted { $0.day < $1.day }
    }

    /// Stored snapshots over the derived points (a stored day wins), oldest first.
    public static func merge(_ derived: [RatingPoint], stored: [RatingSnapshot], calendar: Calendar = .current) -> [RatingPoint] {
        var byDay: [String: RatingPoint] = [:]
        for p in derived { byDay[p.day] = p }
        for r in stored { byDay[r.day] = RatingPoint(day: r.day, date: start(of: r.day, calendar: calendar), rating: r.rating) }
        return byDay.values.sorted { $0.day < $1.day }
    }

    /// The row to store for `rating` now, or nil when today's row already says so.
    public static func nextSnapshot(today: RatingSnapshot?, rating: Double, now: Date, calendar: Calendar = .current) -> RatingSnapshot? {
        guard rating.isFinite, rating > 0 else { return nil }
        let d = day(now, calendar: calendar)
        let value = Int(rating.rounded())
        if let today, today.day == d, today.rating == value { return nil }
        return RatingSnapshot(day: d, rating: value, at: now)
    }

    /// The points within the last month / three months, or all of them. The rating the range
    /// starts with (the last point before it) opens the line at the range's first day.
    public static func points(_ points: [RatingPoint], in range: RatingRange, now: Date = .now, calendar: Calendar = .current) -> [RatingPoint] {
        guard range != .all else { return points }
        let from = calendar.date(byAdding: .day, value: range == .month ? -30 : -91, to: calendar.startOfDay(for: now)) ?? now
        let inside = points.filter { $0.date >= from }
        guard let before = points.last(where: { $0.date < from }), inside.first?.day != day(from, calendar: calendar) else { return inside }
        return [RatingPoint(day: day(from, calendar: calendar), date: from, rating: before.rating)] + inside
    }

    /// Even y gridlines that cover `min`…`max`: the finest step (10, 25, 50, 100 …) with at
    /// most five lines.
    public static func yTicks(min: Int, max: Int) -> [Int] {
        let hi = Swift.max(max, min + 20)
        for step in [10, 25, 50, 100, 200, 250, 500, 1000] {
            let low = Int((Double(min) / Double(step)).rounded(.down)) * step
            let top = Swift.max(Int((Double(hi) / Double(step)).rounded(.up)) * step, low + 2 * step)
            if (top - low) / step + 1 <= 5 { return stride(from: low, through: top, by: step).map { $0 } }
        }
        let low = Int((Double(min) / 1000).rounded(.down)) * 1000
        return [low, low + 1000, low + 2000]
    }
}

/// The daily snapshots in one JSON file (Application Support). Unreadable or missing reads as
/// empty; a write replaces the file atomically.
public struct RatingSnapshotStore: Sendable {
    public let url: URL

    public init(url: URL) { self.url = url }

    /// `Application Support/rating-history.json`.
    public static var standard: RatingSnapshotStore {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return RatingSnapshotStore(url: dir.appendingPathComponent("rating-history.json"))
    }

    public func load() -> [RatingSnapshot] {
        guard let data = try? Data(contentsOf: url) else { return [] }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return ((try? decoder.decode([RatingSnapshot].self, from: data)) ?? []).sorted { $0.day < $1.day }
    }

    /// Stores today's rating (once per change); true when a row was written.
    @discardableResult
    public func record(_ rating: Int, now: Date = .now, calendar: Calendar = .current) -> Bool {
        var rows = load()
        let today = RatingHistory.day(now, calendar: calendar)
        guard let row = RatingHistory.nextSnapshot(today: rows.first { $0.day == today }, rating: Double(rating), now: now, calendar: calendar) else {
            return false
        }
        rows.removeAll { $0.day == row.day }
        rows.append(row)
        rows.sort { $0.day < $1.day }
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        guard let data = try? encoder.encode(rows) else { return false }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        return (try? data.write(to: url, options: .atomic)) != nil
    }
}
