import Foundation

// Head-to-head: every game between two players that Lichess broadcast. Broadcasts are found by
// each player's surname (Lichess searches names and player lists), the ones found for both are
// read as PGN, and the games with both players kept, newest first. Players are matched by FIDE
// id, by surname when a PGN has no id.

public struct H2HPlayer: Codable, Sendable, Hashable {
    public var name: String
    public var fideId: Int?
    public var fed: String?
    public var title: String?

    public init(name: String, fideId: Int? = nil, fed: String? = nil, title: String? = nil) {
        self.name = name
        self.fideId = fideId
        self.fed = fed
        self.title = title
    }

    public init(_ fide: FidePlayer) {
        self.init(name: fide.name, fideId: fide.id, fed: fide.fed, title: fide.title)
    }

    public var shortName: String { ProNames.short(name) }
    public var displayName: String { ProNames.display(name) }
}

public struct H2HScore: Sendable, Equatable {
    public var aWins = 0
    public var bWins = 0
    public var draws = 0
    public var ongoing = 0
    /// Points, draws counting a half.
    public var aPoints = 0.0
    public var bPoints = 0.0
}

public enum HeadToHead {
    /// The shipped match-up: the 2026 World Championship.
    public static let gukesh = H2HPlayer(name: "Gukesh D", fideId: 46616543, fed: "IND", title: "GM")
    public static let sindarov = H2HPlayer(name: "Sindarov, Javokhir", fideId: 14205483, fed: "UZB", title: "GM")
    public static let preset = (gukesh, sindarov)

    /// Most broadcasts read per match-up (event PGNs can be large).
    public static let maxTours = 10
    /// A result is kept an hour, then rebuilt (the broadcasts it reads are edge-cached).
    public static let maxAge: TimeInterval = 3600
    /// Events read at once, and tries again when the worker is busy (503).
    public static let concurrentEvents = 2
    public static let retries = 2

    static func fold(_ s: String) -> String {
        s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
            .trimmingCharacters(in: .whitespaces)
    }

    /// The word Lichess's broadcast search finds a player by.
    public static func searchTerm(_ name: String) -> String { ProNames.short(name) }

    public static func isPlayer(_ side: ProSide, _ who: H2HPlayer) -> Bool {
        if let a = side.fideId, let b = who.fideId { return a == b }
        return fold(ProNames.short(side.name)) == fold(ProNames.short(who.name))
    }

    public static func isPreset(_ a: H2HPlayer, _ b: H2HPlayer) -> Bool {
        isPlayer(ProSide(name: a.name, fideId: a.fideId), gukesh) && isPlayer(ProSide(name: b.name, fideId: b.fideId), sindarov)
    }

    /// Games with both players, one copy each, newest first.
    public static func filter(_ games: [ProPgnGame], _ a: H2HPlayer, _ b: H2HPlayer) -> [ProPgnGame] {
        var seen = Set<String>()
        let found = games.filter { g in
            let both = (isPlayer(g.white, a) && isPlayer(g.black, b)) || (isPlayer(g.white, b) && isPlayer(g.black, a))
            return both && seen.insert(g.gameId).inserted
        }
        return found.sorted { x, y in
            let (dx, dy) = (x.date ?? .distantPast, y.date ?? .distantPast)
            if dx != dy { return dx > dy }
            return (Double(x.round ?? "") ?? 0) > (Double(y.round ?? "") ?? 0)
        }
    }

    /// The score from `a`'s side.
    public static func score(_ games: [ProPgnGame], a: H2HPlayer) -> H2HScore {
        var score = H2HScore()
        for g in games {
            let aWhite = isPlayer(g.white, a)
            switch g.result {
            case .ongoing: score.ongoing += 1
            case .draw:
                score.draws += 1
                score.aPoints += 0.5
                score.bPoints += 0.5
            case .whiteWins, .blackWins:
                if (g.result == .whiteWins) == aWhite {
                    score.aWins += 1
                    score.aPoints += 1
                } else {
                    score.bWins += 1
                    score.bPoints += 1
                }
            }
        }
        return score
    }

    /// 7.5 → "7½", 0.5 → "½".
    public static func points(_ n: Double) -> String {
        let whole = Int(n.rounded(.down))
        guard n - Double(whole) >= 0.5 else { return String(whole) }
        return whole == 0 ? "½" : "\(whole)½"
    }

    /// Broadcasts found for both players, in `a`'s order (newest first), at most `maxTours`.
    public static func sharedTours(_ a: [BroadcastEntry], _ b: [BroadcastEntry]) -> [String] {
        let inB = Set(b.map(\.tour.id))
        var out: [String] = []
        for e in a where inB.contains(e.tour.id) && !out.contains(e.tour.id) { out.append(e.tour.id) }
        return Array(out.prefix(maxTours))
    }

    /// The cache key of a match-up, the same either way round.
    public static func key(_ a: H2HPlayer, _ b: H2HPlayer) -> String {
        func id(_ p: H2HPlayer) -> String { p.fideId.map(String.init) ?? fold(ProNames.short(p.name)) }
        return "h2h:" + [id(a), id(b)].sorted().joined(separator: ":")
    }
}
