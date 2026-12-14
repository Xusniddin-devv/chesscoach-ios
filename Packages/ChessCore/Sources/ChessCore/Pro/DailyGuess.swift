import Foundation

// Guess the GM's move: one decisive game a day from the year's elite events, guessed from the
// winner's side ("Find Sindarov's move"). Free players get one pro game to guess a day; Coach
// Pro any number.

public struct DailyGuess: Codable, Sendable, Hashable {
    public var game: ProPgnGame
    public var tourId: String
    /// The side to guess: the winner's.
    public var side: Piece.Color
    /// The card's picture: the position after move 15.
    public var fen: String

    /// The player to guess.
    public var player: ProSide { side == .white ? game.white : game.black }
}

public enum DailyGuessPicker {
    /// The pool, one event a day in turn: World Championship, Candidates, Tata Steel Masters 2026.
    public static let tours = ["qfkdt8mn", "BLA70Vds", "3COxSfdj"]
    /// Short games teach little: at least 30 moves.
    public static let minPlies = 60
    /// The card shows the position after move 15.
    public static let cardPlies = 30

    /// Days since 1970 in `calendar`'s time zone (the daily game changes at local midnight).
    public static func dayNumber(_ date: Date, calendar: Calendar = .current) -> Int {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let day = utc.date(from: DateComponents(year: c.year, month: c.month, day: c.day)) ?? date
        return Int((day.timeIntervalSince1970 / 86_400).rounded(.down))
    }

    /// Local day as YYYY-MM-DD.
    public static func dayKey(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// The day's game from one event's games: decisive, long enough, the same all day.
    public static func pick(_ games: [ProPgnGame], day: Int) -> (game: ProPgnGame, side: Piece.Color)? {
        let pool = games.filter { ($0.result == .whiteWins || $0.result == .blackWins) && $0.plies >= minPlies }
            .sorted { $0.gameId < $1.gameId }
        guard !pool.isEmpty else { return nil }
        let index = ((day &* 7919) % pool.count + pool.count) % pool.count
        let game = pool[index]
        return (game, game.result == .whiteWins ? .white : .black)
    }

    /// The tour tried first on `day`, then the others in turn.
    public static func tourOrder(day: Int) -> [String] {
        (0..<tours.count).map { tours[(day + $0) % tours.count] }
    }
}

/// One pro game to guess a day for free players; Coach Pro is unlimited.
public enum ProGuessAllowance {
    /// `last`: the day (YYYY-MM-DD) and game id of the last free guess.
    public static func canGuess(gameId: String, isPro: Bool, now: Date = .now,
                                last: (day: String?, gameId: String?), calendar: Calendar = .current) -> Bool {
        if isPro { return true }
        return last.day != DailyGuessPicker.dayKey(now, calendar: calendar) || last.gameId == gameId
    }
}
