import Foundation
import ChessKit

// Broadcast PGN (a round or a whole event, many games in one text) → pro games, and a pro game →
// a `GameSnapshot` that opens in Review like any other game (source "pro", both players named).
// Pro games are never stored with the user's games: they live in the Pro cache on this device
// only, so they stay out of the rating, stats, plan, streak and iCloud sync.

/// One game of a broadcast PGN.
public struct ProPgnGame: Codable, Sendable, Hashable, Identifiable {
    /// This game's PGN text.
    public var pgn: String
    /// Lichess's game id inside the round, from GameURL / Site.
    public var gameId: String
    public var roundId: String?
    public var white: ProSide
    public var black: ProSide
    public var result: GameResult
    /// The broadcast's name.
    public var event: String
    /// The round tag ("6", "8.7").
    public var round: String?
    /// The round as the broadcast names it in its URL ("Game 6", "Round 8").
    public var roundName: String?
    public var date: Date?
    /// Plies in the main line.
    public var plies: Int
    /// The game's page on Lichess.
    public var url: String?

    public var id: String { gameId }
}

/// Who played a pro game and where.
public struct ProInfo: Codable, Sendable, Hashable {
    public var white: ProSide
    public var black: ProSide
    /// The broadcast's name.
    public var event: String
    /// The round as the broadcast names it ("Game 6", "Round 8").
    public var round: String?
    public var tourId: String?
    public var roundId: String?
    /// Lichess's game id inside the round (live refresh finds the game by it).
    public var gameId: String

    public func side(_ color: Piece.Color) -> ProSide { color == .white ? white : black }
}

/// A pro game ready for Review: the snapshot (`source` "pro") and its players.
public struct ProGame: Codable, Sendable, Hashable, Identifiable {
    public var snapshot: GameSnapshot
    public var info: ProInfo

    public var id: String { info.gameId }
    public var isLive: Bool { snapshot.result == .ongoing }

    public init(snapshot: GameSnapshot, info: ProInfo) {
        self.snapshot = snapshot
        self.info = info
    }
}

extension GameSnapshot: Hashable {
    public func hash(into hasher: inout Hasher) {
        hasher.combine(id)
        hasher.combine(moves)
        hasher.combine(result)
    }
}

public enum ProPGN {
    /// The games of a multi-game PGN, each with its own tags and moves.
    public static func split(_ text: String) -> [String] {
        var out: [String] = []
        var current: [Substring] = []
        var seenMoves = false
        for line in text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            let isTag = trimmed.hasPrefix("[") && trimmed.hasSuffix("]")
            if isTag && seenMoves {
                out.append(current.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines))
                current = []
                seenMoves = false
            }
            if !isTag && !trimmed.isEmpty { seenMoves = true }
            current.append(line)
        }
        let last = current.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        if !last.isEmpty { out.append(last) }
        return out
    }

    private static func isId(_ s: Substring?) -> Bool {
        guard let s, s.count == 8 else { return false }
        return s.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
    }

    /// The last path segment of a broadcast URL and the one before it (game id / round id).
    static func urlIds(_ url: String?) -> (roundId: String?, gameId: String?) {
        guard let url else { return (nil, nil) }
        let parts = url.split(separator: "?").first.map { $0.split(separator: "/") } ?? []
        let last = parts.last, before = parts.count >= 2 ? parts[parts.count - 2] : nil
        return (isId(before) ? before.map(String.init) : nil, isId(last) ? last.map(String.init) : nil)
    }

    /// ".../game-6/L3j03TZq" → "Game 6".
    static func roundName(_ url: String?) -> String? {
        let parts = url?.split(separator: "?").first.map { $0.split(separator: "/") } ?? []
        guard parts.count >= 3 else { return nil }
        let slug = parts[parts.count - 2]
        guard slug != "-" else { return nil }
        let words = slug.split(separator: "-")
        guard let first = words.first else { return nil }
        return ([first.prefix(1).uppercased() + first.dropFirst()] + words.dropFirst().map(String.init)).joined(separator: " ")
    }

    private static func side(_ tags: [String: String], _ color: String) -> ProSide {
        func nonEmpty(_ key: String) -> String? { tags[key].flatMap { $0.isEmpty ? nil : $0 } }
        return ProSide(name: tags[color] ?? "?", title: nonEmpty("\(color)Title"),
                       rating: tags["\(color)Elo"].flatMap { Int($0) }, fideId: tags["\(color)FideId"].flatMap { Int($0) },
                       fed: nonEmpty("\(color)Fed"))
    }

    /// Every game of a broadcast PGN that names both players.
    public static func parse(_ text: String) -> [ProPgnGame] {
        split(text).compactMap { pgn -> ProPgnGame? in
            guard let game = PGNGame.parse(pgn), let white = game.tags["White"], !white.isEmpty,
                  let black = game.tags["Black"], !black.isEmpty else { return nil }
            let tags = game.tags
            let url = tags["GameURL"] ?? tags["Site"]
            let ids = urlIds(url)
            let gameId = ids.gameId ?? String(PGNImporter.stableId(platform: .lichess, key: pgn).uuidString.prefix(8))
            return ProPgnGame(
                pgn: pgn, gameId: gameId, roundId: ids.roundId ?? urlIds(tags["BroadcastURL"]).gameId,
                white: side(tags, "White"), black: side(tags, "Black"),
                result: GameResult(rawValue: tags["Result"] ?? "*") ?? .ongoing,
                event: tags["BroadcastName"] ?? tags["Event"] ?? "", round: tags["Round"],
                roundName: roundName(tags["BroadcastURL"]), date: PGNImporter.date(tags),
                plies: game.sans.count, url: url.flatMap { $0.hasPrefix("https://") ? $0 : nil })
        }
    }

    /// The snapshot id of a pro game: the same broadcast game always maps to the same id.
    public static func snapshotId(_ gameId: String) -> UUID {
        PGNImporter.stableId(platform: .lichess, key: "pro:\(gameId)")
    }

    /// A pro game ready for Review: both players named, the board facing `side`, silent mode, no
    /// analysis yet (Review runs the coach on it). Nil when a move doesn't parse.
    public static func game(_ game: ProPgnGame, side: Piece.Color = .white, tourId: String? = nil,
                            roundName: String? = nil, photos: [Piece.Color: String] = [:]) -> ProGame? {
        guard let parsed = PGNGame.parse(game.pgn) else { return nil }
        let startFen = (parsed.tags["SetUp"] == "1" ? parsed.tags["FEN"] : nil) ?? Rules.startFen
        var fen = startFen
        var moves: [String] = []
        var sans: [String] = []
        for san in parsed.sans {
            guard let uci = PGNImporter.uci(san: san, fen: fen), let applied = Rules.apply(uci: uci, to: fen) else { return nil }
            moves.append(uci)
            sans.append(applied.san)
            fen = applied.fenAfter
        }
        var white = game.white, black = game.black
        white.photo = photos[.white] ?? white.photo
        black.photo = photos[.black] ?? black.photo
        let other = side == .white ? black : white
        let snapshot = GameSnapshot(
            id: snapshotId(game.gameId), date: game.date ?? .now, botId: "", userColor: side, mode: .silent,
            startFen: startFen, moves: moves, sans: sans, result: game.result, verdicts: [],
            analysisVersion: 1, playerRatingUsed: PlayerProfile.defaultRating,
            source: GameSnapshot.Source.pro, opponentName: other.name, opponentRating: other.rating,
            externalURL: game.url)
        let info = ProInfo(white: white, black: black, event: game.event,
                           round: roundName ?? game.roundName ?? game.round, tourId: tourId,
                           roundId: game.roundId, gameId: game.gameId)
        return ProGame(snapshot: snapshot, info: info)
    }

    /// The position after `plies` half-moves of a PGN (fewer when the game is shorter).
    public static func fen(after plies: Int, pgn: String) -> String {
        var fen = Rules.startFen
        for san in (PGNGame.parse(pgn)?.sans ?? []).prefix(plies) {
            guard let uci = PGNImporter.uci(san: san, fen: fen), let applied = Rules.apply(uci: uci, to: fen) else { break }
            fen = applied.fenAfter
        }
        return fen
    }
}
