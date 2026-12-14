import Foundation

// What masters played in a position (the Lichess masters explorer through the worker's
// /api/pro/masters?fen=, and one master game's PGN through /api/pro/masters/pgn/{id}), for
// Review's "GMs here played …" line at the player's first big mistake. Port of the web's
// src/pro/masters.ts (feat/web). No data, offline or slow: no line at all.

public struct MasterPlayer: Codable, Sendable, Hashable {
    public var name: String
    public var rating: Int?
}

public struct MasterGameRef: Codable, Sendable, Hashable, Identifiable {
    /// The explorer's 8-character game id.
    public var id: String
    public var white: MasterPlayer
    public var black: MasterPlayer
    public var winner: Piece.Color?
    public var year: Int?
    /// The move this game played from the position (top games only).
    public var uci: String?

    /// "Carlsen – Anand · 2012" with family names only.
    public var title: String {
        func family(_ name: String) -> String { String(name.split(separator: ",").first ?? "").trimmingCharacters(in: .whitespaces) }
        return "\(family(white.name)) – \(family(black.name))" + (year.map { " · \($0)" } ?? "")
    }
}

public struct MasterMove: Codable, Sendable, Hashable, Identifiable {
    public var uci: String
    public var san: String
    public var games: Int
    public var white: Int
    public var draws: Int
    public var black: Int
    public var averageRating: Int?
    /// One game with this move (the explorer gives it for rare moves).
    public var game: MasterGameRef?

    public var id: String { uci }
}

public struct MastersPosition: Codable, Sendable, Hashable {
    /// Master games that reached the position.
    public var total: Int
    /// Most played first.
    public var moves: [MasterMove]
    public var topGames: [MasterGameRef]
    public var opening: Opening?

    /// The share of master games that went `uci`, 0...100.
    public func share(_ uci: String) -> Int {
        guard let move = moves.first(where: { $0.uci == uci }), total > 0 else { return 0 }
        return Int((Double(move.games) / Double(total) * 100).rounded())
    }

    /// A master game to show: the top move's own game, else the first top game.
    public var sampleGame: MasterGameRef? {
        let top = moves.first
        return topGames.first { $0.uci != nil && $0.uci == top?.uci } ?? top?.game ?? topGames.first
            ?? moves.first { $0.game != nil }?.game
    }
}

extension Opening: Hashable {
    public func hash(into hasher: inout Hasher) {
        hasher.combine(eco)
        hasher.combine(name)
    }
}

public enum Masters {
    /// Review shows the masters line for positions up to this move number.
    public static let maxMove = 20
    /// The explorer is slow at times; past this the line just doesn't show.
    public static let timeout: TimeInterval = 4

    private static let uciPattern = try! NSRegularExpression(pattern: "^[a-h][1-8][a-h][1-8][qrbn]?$")

    private static func isUci(_ s: String) -> Bool {
        uciPattern.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
    }

    private static func count(_ x: Any?) -> Int {
        guard let n = x as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue.isFinite, n.doubleValue >= 0 else { return 0 }
        return Int(n.doubleValue.rounded(.down))
    }

    private static func player(_ x: Any?) -> MasterPlayer? {
        guard let o = x as? [String: Any], let name = (o["name"] as? String)?.trimmingCharacters(in: .whitespaces), !name.isEmpty else { return nil }
        let rating = (o["rating"] as? NSNumber).flatMap { CFGetTypeID($0) == CFBooleanGetTypeID() || !$0.doubleValue.isFinite ? nil : Int($0.doubleValue.rounded()) }
        return MasterPlayer(name: name, rating: rating)
    }

    private static func gameRef(_ x: Any?) -> MasterGameRef? {
        guard let o = x as? [String: Any], let id = o["id"] as? String, id.count == 8,
              id.unicodeScalars.allSatisfy({ $0.isASCII && CharacterSet.alphanumerics.contains($0) }),
              let white = player(o["white"]), let black = player(o["black"]) else { return nil }
        let winner: Piece.Color? = (o["winner"] as? String) == "white" ? .white : (o["winner"] as? String) == "black" ? .black : nil
        let year = (o["year"] as? NSNumber).flatMap { n -> Int? in
            CFGetTypeID(n) != CFBooleanGetTypeID() && n.doubleValue == n.doubleValue.rounded() ? n.intValue : nil
        }
        return MasterGameRef(id: id, white: white, black: black, winner: winner, year: year, uci: o["uci"] as? String)
    }

    /// The explorer's answer, checked field by field (it's untrusted); nil when it isn't an object.
    public static func parse(_ data: Data) -> MastersPosition? {
        guard let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        var moves: [MasterMove] = []
        for case let m as [String: Any] in (json["moves"] as? [Any]) ?? [] {
            guard let uci = m["uci"] as? String, let san = m["san"] as? String, isUci(uci) else { continue }
            let (w, d, b) = (count(m["white"]), count(m["draws"]), count(m["black"]))
            guard w + d + b > 0 else { continue }
            let avg = (m["averageRating"] as? NSNumber).flatMap { $0.doubleValue > 0 ? Int($0.doubleValue.rounded()) : nil }
            var move = MasterMove(uci: uci, san: san, games: w + d + b, white: w, draws: d, black: b, averageRating: avg)
            if var game = gameRef(m["game"]) {
                game.uci = nil
                move.game = game
            }
            moves.append(move)
        }
        // Stable: equal counts keep the explorer's order.
        moves = moves.enumerated().sorted { ($1.element.games, $0.offset) < ($0.element.games, $1.offset) }.map(\.element)
        let topGames = ((json["topGames"] as? [Any]) ?? []).compactMap(gameRef)
        let total = count(json["white"]) + count(json["draws"]) + count(json["black"])
        var opening: Opening?
        if let o = json["opening"] as? [String: Any], let eco = o["eco"] as? String, let name = o["name"] as? String {
            opening = Opening(eco: eco, name: name)
        }
        return MastersPosition(total: max(total, moves.reduce(0) { $0 + $1.games }), moves: moves, topGames: topGames, opening: opening)
    }

    /// The move number of `fen`'s side to move (field 6).
    public static func moveNumber(_ fen: String) -> Int {
        let parts = fen.split(separator: " ")
        guard parts.count > 5, let n = Int(parts[5]), n > 0 else { return 1 }
        return n
    }

    /// The FEN as the worker keys it: trimmed, single spaces.
    public static func normalized(_ fen: String) -> String {
        fen.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// The ply after the game's first move out of `fen` (Review opens there); 0 when never reached.
    public static func plyAfter(startFen: String, moves: [String], fen: String) -> Int {
        func key(_ f: String) -> String { f.split(separator: " ").prefix(3).joined(separator: " ") }
        let target = key(fen)
        var current = startFen
        for (i, uci) in moves.enumerated() {
            if key(current) == target { return i + 1 }
            guard let applied = Rules.apply(uci: uci, to: current) else { break }
            current = applied.fenAfter
        }
        return 0
    }
}

extension ProAPI.Path {
    public static func masters(_ fen: String) -> String { "masters?fen=\(escape(Masters.normalized(fen)))" }
    public static func masterPgn(_ id: String) -> String { "masters/pgn/\(id)" }
}

extension ProAPI {
    /// Masters' moves in `fen`; nil when there are none, offline, slow, or past move 20.
    public func masters(at fen: String) async -> MastersPosition? {
        guard Masters.moveNumber(fen) <= Masters.maxMove else { return nil }
        guard let answer = try? await data(ProAPI.Path.masters(fen), maxAge: 7 * 24 * 3600, timeout: Masters.timeout),
              let position = Masters.parse(answer.data), !position.moves.isEmpty else { return nil }
        return position
    }

    /// A master game as a pro game (Review opens it like any broadcast game), the board facing
    /// `side`; the kept copy when it was opened before. Nil when it can't be read.
    public func masterGame(_ ref: MasterGameRef, side: Piece.Color) async -> ProGame? {
        if let kept = storedGame(ref.id) { return kept }
        guard let answer = try? await data(ProAPI.Path.masterPgn(ref.id), maxAge: 30 * 24 * 3600),
              var pgn = ProAPI.pgn(answer.data)?.first else { return nil }
        pgn.gameId = ref.id
        pgn.roundId = nil
        return prepare(pgn, side: side, tourId: nil, roundName: nil)
    }
}
