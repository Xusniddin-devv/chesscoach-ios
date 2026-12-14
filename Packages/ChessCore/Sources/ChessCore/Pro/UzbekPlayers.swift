import Foundation

// Uzbek players: games of players from Uzbekistan (FIDE federation UZB) in the current and recent
// broadcasts. Candidate rounds: what's on now in Uzbekistan, the latest broadcast of each of the
// country's best-known players, recent broadcasts held in Uzbekistan, then the top live events;
// their boards are read and the ones with a UZB player kept.

public struct UzbekGame: Codable, Sendable, Hashable, Identifiable {
    public var game: ProGameRow
    public var tour: ProTour
    public var roundName: String
    public var live: Bool
    public var startsAt: Date?

    public var id: String { game.id }

    /// The Uzbek player's colour (White when both are).
    public var side: Piece.Color {
        game.black.fed == UzbekPlayers.fed && game.white.fed != UzbekPlayers.fed ? .black : .white
    }
}

public enum UzbekPlayers {
    public static let fed = "UZB"
    /// Searched by name so their latest event shows even when it isn't in the top list.
    public static let stars = ["Sindarov", "Abdusattorov", "Yakubboev", "Vokhidov"]
    /// Most rounds read for one refresh.
    public static let maxRounds = 16
    public static let maxAge: TimeInterval = 5 * 60

    static func inUzbekistan(_ e: BroadcastEntry) -> Bool {
        "\(e.tour.location ?? "") \(e.tour.name)"
            .range(of: #"uzbekistan|o[‘'ʻ]?zbekiston|tashkent|samarkand|nukus|bukhara"#,
                   options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Rounds worth reading for Uzbek players, most promising first, no repeats.
    public static func candidates(top: ProTopLists, stars: [[BroadcastEntry]]) -> [BroadcastEntry] {
        var picked: [BroadcastEntry] = []
        func add(_ e: BroadcastEntry?) {
            if let e, !picked.contains(where: { $0.round.id == e.round.id }) { picked.append(e) }
        }
        let active = BroadcastParser.sorted(top.active)
        active.filter(inUzbekistan).forEach(add)
        stars.forEach { add($0.first) }
        top.past.filter(inUzbekistan).prefix(3).forEach(add)
        active.prefix(10).forEach(add)
        return Array(picked.prefix(maxRounds))
    }

    public static func hasUzbekPlayer(_ g: ProGameRow) -> Bool { g.white.fed == fed || g.black.fed == fed }

    /// Boards with a UZB player: live first, then elite events, then the strongest pairing.
    public static func games(_ rounds: [ProRoundView]) -> [UzbekGame] {
        var out: [UzbekGame] = []
        for r in rounds {
            for game in r.games where hasUzbekPlayer(game) {
                out.append(UzbekGame(game: game, tour: r.tour, roundName: r.round.name,
                                     live: game.result == .ongoing && r.round.ongoing, startsAt: r.round.startsAt))
            }
        }
        func strength(_ g: ProGameRow) -> Int { max(g.white.rating ?? 0, g.black.rating ?? 0) }
        return out.enumerated().sorted { a, b in
            let (x, y) = (a.element, b.element)
            if x.live != y.live { return x.live }
            if x.tour.tier != y.tour.tier { return x.tour.tier > y.tour.tier }
            if strength(x.game) != strength(y.game) { return strength(x.game) > strength(y.game) }
            return a.offset < b.offset
        }.map(\.element)
    }
}
