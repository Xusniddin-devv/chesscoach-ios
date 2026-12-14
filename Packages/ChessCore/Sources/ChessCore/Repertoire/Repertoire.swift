import Foundation

// The player's opening repertoire, built from their own games (bot games and imports; never pro
// games or the analysis board): for each colour a move tree with games and score, the openings
// they play (named by the opening book), where they leave the book, and the weak spots: the
// position where their first big mistake of the opening happened (stored review verdicts:
// mistake, miss or blunder, a drop of 10+ points of win chance), or, for lost games nobody has
// reviewed yet, the move where they left the book (when that keeps happening). Port of the web's
// core/repertoire/Repertoire.ts (feat/web).

public struct Tally: Equatable, Sendable {
    public var games = 0
    public var wins = 0
    public var draws = 0
    public var losses = 0

    public init(games: Int = 0, wins: Int = 0, draws: Int = 0, losses: Int = 0) {
        self.games = games
        self.wins = wins
        self.draws = draws
        self.losses = losses
    }

    /// Points per game from the player's side, 0...100.
    public var score: Int {
        games == 0 ? 0 : Int(((Double(wins) + Double(draws) / 2) / Double(games) * 100).rounded())
    }

    mutating func add(_ o: RepertoireOutcome) {
        games += 1
        switch o {
        case .win: wins += 1
        case .draw: draws += 1
        case .loss: losses += 1
        }
    }
}

public enum RepertoireOutcome: Sendable { case win, draw, loss }

public final class RepNode: @unchecked Sendable {
    public var tally = Tally()
    /// UCI moves from the start position to here.
    public let path: [String]
    /// The move into this node ("" at the root).
    public let uci: String
    public let san: String
    public let fen: String
    /// The deepest named opening on the way here.
    public let opening: Opening?
    /// Most played first.
    public internal(set) var children: [RepNode] = []

    init(path: [String], uci: String, san: String, fen: String, opening: Opening?) {
        self.path = path
        self.uci = uci
        self.san = san
        self.fen = fen
        self.opening = opening
    }

    /// The node at `path` below this one, or nil when the player never played it.
    public func node(at path: [String]) -> RepNode? {
        var node: RepNode? = self
        for uci in path {
            node = node?.children.first { $0.uci == uci }
            if node == nil { return nil }
        }
        return node
    }

    /// The most played line from here down (the "top line"), as nodes.
    public func mainLine(plies: Int = Repertoire.treePlies) -> [RepNode] {
        var out: [RepNode] = []
        var n = self
        while out.count < plies, let first = n.children.first {
            n = first
            out.append(n)
        }
        return out
    }

    /// The path down the only move played until the games split (at most six plies).
    public var firstBranch: [String] {
        var n = self
        while n.children.count == 1, n.path.count < 6 { n = n.children[0] }
        return n.path
    }
}

/// An opening family ("Sicilian Defense") the player plays with one colour.
public struct OpeningLine: Equatable, Sendable {
    public var name: String
    public var eco: String
    public var color: Piece.Color
    public var tally = Tally()
}

public struct WeakSpot: Equatable, Sendable, Identifiable {
    public enum Kind: Sendable { case mistake, book }

    /// Stable while the games don't change: colour and the path.
    public var id: String
    public var color: Piece.Color
    /// UCI moves before the player's move.
    public var path: [String]
    public var sans: [String]
    /// The position, the player to move.
    public var fen: String
    /// The move the player made here most often.
    public var played: (uci: String, san: String)
    /// The engine's line from `fen` (the fix first), when a review stored it.
    public var fix: (uci: String, san: String, line: [String])?
    public var kind: Kind
    /// Games where this happened, and how many of them were lost.
    public var games: Int
    public var losses: Int
    /// Average drop in win chance (mistakes).
    public var drop: Double?
    public var opening: Opening?
    public var moveNumber: Int

    public static func == (a: WeakSpot, b: WeakSpot) -> Bool {
        a.id == b.id && a.played.uci == b.played.uci && a.fix?.line == b.fix?.line && a.games == b.games && a.losses == b.losses
    }
}

public struct Repertoire: Sendable {
    public var color: Piece.Color
    public var tally: Tally
    public var root: RepNode
    public var openings: [OpeningLine]
    public var weakSpots: [WeakSpot]
    /// Median move number where the player made the first move out of the book.
    public var bookExit: Int?

    /// Plies the move tree keeps (ten moves each side).
    public static let treePlies = 20
    /// A big mistake counts as "the first" within the first twenty moves (Review's masters card).
    public static let weakMaxPly = 40
    /// Lines to fix stop at move 12: past that a position is a one-off of one game.
    public static let spotMaxPly = 24
    /// "Big" mistakes, the existing classification (win chance down by 10 points or more).
    public static let bigMistakes: Set<MoveClass> = [.mistake, .miss, .blunder]
    /// An opening needs this many games before an insight names it.
    public static let minGamesForInsight = 2

    public static func outcome(_ s: GameSnapshot) -> RepertoireOutcome? {
        switch s.result {
        case .draw: .draw
        case .whiteWins: s.userColor == .white ? .win : .loss
        case .blackWins: s.userColor == .black ? .win : .loss
        case .ongoing: nil
        }
    }

    /// The opening family: "Sicilian Defense: Najdorf Variation" → "Sicilian Defense".
    public static func family(_ name: String) -> String {
        String(name.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
            .trimmingCharacters(in: .whitespaces)
    }

    /// The game's verdicts: the stored review, else the ones Training graded live.
    static func verdicts(_ s: GameSnapshot) -> [Verdict] { s.analysis?.verdicts ?? s.verdicts }

    /// The player's first big mistake within the first 20 moves, if graded.
    public static func firstBigMistake(_ s: GameSnapshot) -> Verdict? {
        verdicts(s)
            .filter { $0.mover == s.userColor && $0.ply <= weakMaxPly && bigMistakes.contains($0.classification) }
            .min { $0.ply < $1.ply }
    }

    private static func positionKey(_ fen: String) -> String { fen.split(separator: " ").prefix(4).joined(separator: " ") }
    private static func moverAt(_ ply: Int) -> Piece.Color { ply % 2 == 0 ? .white : .black }
    private static func moveNumberAt(_ ply: Int) -> Int { ply / 2 + 1 }

    /// Builds one colour's repertoire from the player's games (others and unfinished ones are skipped).
    public static func build(_ games: [GameSnapshot], color: Piece.Color,
                             lookup: (String) -> Opening? = OpeningBook.lookup(fen:)) -> Repertoire {
        let start = Rules.startFen
        let root = RepNode(path: [], uci: "", san: "", fen: start, opening: nil)
        var tally = Tally()
        var families: [String: OpeningLine] = [:]
        struct SpotEntry { var spot: WeakSpot; var played: [String: (san: String, n: Int)]; var playedOrder: [String] = []; var drops: [Double] }
        var spots: [String: SpotEntry] = [:]
        var spotOrder: [String] = []
        var exits: [Int] = []

        for s in games {
            guard s.userColor == color, !s.isProGame, !s.isFreeplay, positionKey(s.startFen) == positionKey(start),
                  let outcome = outcome(s), s.moves.count >= 2 else { continue }
            // Replay.
            var fens = [start]
            var sans: [String] = []
            var fen = start
            var readable = true
            for uci in s.moves {
                guard let applied = Rules.apply(uci: uci, to: fen) else { readable = false; break }
                fen = applied.fenAfter
                fens.append(fen)
                sans.append(applied.san)
            }
            guard readable else { continue }
            tally.add(outcome)
            root.tally.add(outcome)

            // The tree.
            var node = root
            var opening = lookup(start)
            for i in 0..<min(treePlies, s.moves.count) {
                let uci = s.moves[i]
                opening = lookup(fens[i + 1]) ?? opening
                let child: RepNode
                if let existing = node.children.first(where: { $0.uci == uci }) {
                    child = existing
                } else {
                    child = RepNode(path: Array(s.moves.prefix(i + 1)), uci: uci, san: sans[i], fen: fens[i + 1], opening: opening)
                    node.children.append(child)
                }
                child.tally.add(outcome)
                node = child
            }

            // The opening family (deepest name in the first 30 plies).
            var named: Opening?
            for i in 1..<min(fens.count, 31) { named = lookup(fens[i]) ?? named }
            if let named {
                let name = family(named.name)
                var line = families[name] ?? OpeningLine(name: name, eco: named.eco, color: color)
                line.tally.add(outcome)
                families[name] = line
            }

            // Leaving the book: the deepest named position of the first 30 plies.
            var inBook = 0
            for i in 1..<min(fens.count, 31) where lookup(fens[i]) != nil { inBook = i }
            let leftByPlayer = inBook < s.moves.count && moverAt(inBook) == color
            if leftByPlayer { exits.append(moveNumberAt(inBook)) }

            // The weak spot of this game.
            let reviewed = s.analysis != nil
            var at: Int?
            var kind = WeakSpot.Kind.mistake
            var verdict: Verdict?
            if reviewed || !verdicts(s).isEmpty {
                verdict = firstBigMistake(s)
                if let v = verdict, v.ply - 1 < s.moves.count, v.ply <= spotMaxPly { at = v.ply - 1 }
            }
            if !reviewed, at == nil, outcome == .loss, leftByPlayer, inBook < spotMaxPly {
                at = inBook
                kind = .book
            }
            guard let at else { continue }
            let key = "\(color.rawValue):\(positionKey(fens[at]))"
            if spots[key] == nil {
                var o: Opening?
                for i in 0...at { o = lookup(fens[i]) ?? o }
                spots[key] = SpotEntry(spot: WeakSpot(
                    id: "\(color.rawValue):" + s.moves.prefix(at).joined(separator: "-"), color: color,
                    path: Array(s.moves.prefix(at)), sans: Array(sans.prefix(at)), fen: fens[at],
                    played: (s.moves[at], sans[at]), fix: nil, kind: kind, games: 0, losses: 0, drop: nil,
                    opening: o, moveNumber: moveNumberAt(at)), played: [:], drops: [])
                spotOrder.append(key)
            }
            var entry = spots[key]!
            entry.spot.games += 1
            if outcome == .loss { entry.spot.losses += 1 }
            let p = entry.played[s.moves[at]] ?? (sans[at], 0)
            entry.played[s.moves[at]] = (p.san, p.n + 1)
            if kind == .mistake, let verdict {
                // A reviewed mistake outranks a book exit found at the same position.
                entry.spot.kind = .mistake
                entry.drops.append(verdict.winDrop)
                if entry.spot.fix == nil, !verdict.bestMove.isEmpty {
                    let pv = verdict.facts.bestPv.first == verdict.bestMove ? verdict.facts.bestPv : [verdict.bestMove]
                    entry.spot.fix = (verdict.bestMove, verdict.bestSan.isEmpty ? verdict.bestMove : verdict.bestSan, pv)
                }
            }
            if entry.playedOrder.firstIndex(of: s.moves[at]) == nil { entry.playedOrder.append(s.moves[at]) }
            spots[key] = entry
        }

        func sortTree(_ n: RepNode) {
            n.children.sort { ($0.tally.games, $1.san) > ($1.tally.games, $0.san) }
            n.children.forEach(sortTree)
        }
        sortTree(root)

        let weakSpots = spotOrder.compactMap { spots[$0] }
            // One lost game that left the book is noise (the book names positions, not every sound move).
            .filter { $0.spot.kind == .mistake || $0.spot.games >= 2 }
            .map { entry -> WeakSpot in
                var spot = entry.spot
                // Most played first; the first seen wins a tie.
                let most = entry.played.values.map(\.n).max() ?? 0
                if let best = entry.playedOrder.first(where: { entry.played[$0]?.n == most }) {
                    spot.played = (best, entry.played[best]?.san ?? best)
                }
                if !entry.drops.isEmpty { spot.drop = (entry.drops.reduce(0, +) / Double(entry.drops.count) * 10).rounded() / 10 }
                if spot.fix?.uci == spot.played.uci { spot.fix = nil }
                return spot
            }
            .sorted { a, b in
                if a.games != b.games { return a.games > b.games }
                if a.losses != b.losses { return a.losses > b.losses }
                if a.kind != b.kind { return a.kind == .mistake }
                if (a.drop ?? 0) != (b.drop ?? 0) { return (a.drop ?? 0) > (b.drop ?? 0) }
                return a.path.count < b.path.count
            }

        let openings = families.values.sorted { a, b in
            if a.tally.games != b.tally.games { return a.tally.games > b.tally.games }
            if a.tally.score != b.tally.score { return a.tally.score > b.tally.score }
            return a.name < b.name
        }
        let sortedExits = exits.sorted()
        let bookExit = sortedExits.isEmpty ? nil : sortedExits[(sortedExits.count - 1) / 2]
        return Repertoire(color: color, tally: tally, root: root, openings: openings, weakSpots: weakSpots, bookExit: bookExit)
    }

    // MARK: Insights

    public enum Insight: Sendable {
        case losesMost(Piece.Color, OpeningLine)
        case bestIn(Piece.Color, OpeningLine)
        case costsMost(Piece.Color, WeakSpot)
        case leavesBook(Piece.Color, moveNumber: Int)

        public var color: Piece.Color {
            switch self {
            case .losesMost(let c, _), .bestIn(let c, _), .costsMost(let c, _), .leavesBook(let c, _): c
            }
        }
    }

    /// The few things worth saying, most useful first: the opening that loses most (either
    /// colour), the spot that costs most often, where the book ends, the best opening.
    public static func insights(_ reps: [Repertoire], limit: Int = 3) -> [Insight] {
        var out: [Insight] = []
        let candidates = reps.flatMap { $0.openings.filter { $0.tally.games >= minGamesForInsight } }
        let worst = candidates.filter { $0.tally.score < 50 }
            .min { ($0.tally.score, -$0.tally.losses) < ($1.tally.score, -$1.tally.losses) }
        if let worst { out.append(.losesMost(worst.color, worst)) }
        let spot = reps.flatMap(\.weakSpots).filter { $0.games >= minGamesForInsight }
            .min { ($1.games, $1.losses) < ($0.games, $0.losses) }
        if let spot { out.append(.costsMost(spot.color, spot)) }
        if let exit = reps.filter({ $0.bookExit != nil }).min(by: { $0.bookExit! < $1.bookExit! }), let move = exit.bookExit {
            out.append(.leavesBook(exit.color, moveNumber: move))
        }
        let best = candidates.filter { $0.tally.score >= 60 && $0 != worst }
            .min { ($1.tally.score, $1.tally.games) < ($0.tally.score, $0.tally.games) }
        if let best { out.append(.bestIn(best.color, best)) }
        return Array(out.prefix(limit))
    }
}

// MARK: - Drills

/// A weak spot as a drill: a `line` lesson from the start position. The player plays their own
/// side as they played it (the other side's moves come from the same games), then the fix (the
/// engine's move) at the weak spot, then a short way down the engine's line.
public enum RepertoireDrill {
    /// Plies of the engine line played after the fix (reply, your next move).
    public static let fixTail = 2

    /// The drill's lesson; nil when a move doesn't apply or the fix isn't the player's move.
    /// `fixPrompt` is the coach's line at the fix (given the played move's SAN, if any).
    public static func lesson(color: Piece.Color, path: [String], fix: [String], played: String?,
                              title: String, summary: String, fixPrompt: (String?) -> String) -> Lesson? {
        var steps: [LessonStep] = []
        var fen = Rules.startFen
        func side(_ f: String) -> Piece.Color { f.split(separator: " ").dropFirst().first == "b" ? .black : .white }
        for uci in path {
            guard let applied = Rules.apply(uci: uci, to: fen) else { return nil }
            steps.append(LessonStep(uci: uci, san: applied.san, side: side(fen) == color ? .user : .auto, explanation: ""))
            fen = applied.fenAfter
        }
        guard side(fen) == color, !fix.isEmpty else { return nil }
        let playedSan = played.flatMap { Rules.apply(uci: $0, to: fen)?.san }
        for (i, uci) in fix.prefix(1 + fixTail).enumerated() {
            guard let applied = Rules.apply(uci: uci, to: fen) else { break }
            steps.append(LessonStep(uci: uci, san: applied.san, side: side(fen) == color ? .user : .auto,
                                    explanation: i == 0 ? fixPrompt(playedSan) : ""))
            fen = applied.fenAfter
        }
        // End on the player's move: a trailing reply teaches nothing.
        while steps.last?.side == .auto { steps.removeLast() }
        guard steps.count > path.count else { return nil }
        return Lesson(id: "drill:\(color.rawValue):" + path.joined(separator: "-"), track: .openings, title: title,
                      summary: summary, startFen: Rules.startFen, userColor: color, goal: .line, steps: steps)
    }
}
