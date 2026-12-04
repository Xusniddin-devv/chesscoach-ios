import Foundation

/// The coach's one line about a puzzle's solution, in `CoachText` markup: the key move in
/// bold, squares as `[e4]` chips. "**Nf5+** hits the king on [g7] and the queen on [d6]."
/// Built from the position (what the move attacks, check, mate) and the puzzle's themes.
/// Localized: `%@` first argument is always the bold move ("**Nf5+**"); keep `**…**` and `[e4]` markup.
public enum PuzzleExplainer {
    public static func line(for puzzle: Puzzle) -> String? {
        guard let fen = puzzle.solvingFen,
              puzzle.moves.indices.contains(puzzle.firstSolverIndex) else { return nil }
        let uci = puzzle.moves[puzzle.firstSolverIndex]
        guard let applied = Rules.apply(uci: uci, to: fen) else { return nil }
        let move = "**\(applied.san)**"
        let mover = puzzle.solverColor
        let themes = Set(puzzle.themes)
        let mateIn = [1, 2, 3, 4, 5].first { themes.contains("mateIn\($0)") }

        if Rules.isCheckmate(fen: applied.fenAfter) {
            return themes.contains("backRankMate")
                ? String(localized: "\(move) mates on the back rank.", bundle: .module, comment: "Puzzle coach line. Arg: the bold move.")
                : String(localized: "\(move) is checkmate.", bundle: .module, comment: "Puzzle coach line. Arg: the bold move.")
        }
        if let n = mateIn, n > 1 {
            return String(localized: "\(move) starts a mate in \(n). Every reply loses.", bundle: .module,
                          comment: "Puzzle coach line. Args: the bold move, number of moves to mate.")
        }
        let targets = attackedTargets(after: applied.fenAfter, from: Square(String(uci.dropFirst(2).prefix(2))), by: mover)
        if targets.count >= 2 {
            let named = targets.prefix(2).map { objectPhrase($0.kind, on: "[\($0.square.notation)]") }
            return String(localized: "\(move) hits \(named[0]) and \(named[1]) at once.", bundle: .module,
                          comment: "Puzzle coach line (a fork). Args: the bold move, two phrases like 'the king on [e8]'.")
        }
        if applied.isCapture, let taken = Rules.piece(at: Square(String(uci.dropFirst(2).prefix(2))), fen: fen) {
            let sq = taken.square.notation
            if themes.contains("hangingPiece") {
                return takesUnguarded(move, taken.kind, sq)
            }
            if themes.contains("capturingDefender") {
                return String(localized: "\(move) removes the defender. What it guarded falls next.", bundle: .module,
                              comment: "Puzzle coach line. Arg: the bold move.")
            }
            return wins(move, taken.kind, sq)
        }
        if themes.contains("pin") {
            return String(localized: "\(move) pins a piece to something worth more behind it.", bundle: .module,
                          comment: "Puzzle coach line. Arg: the bold move.")
        }
        if themes.contains("skewer") {
            return String(localized: "\(move) skewers: the piece in front moves, the one behind falls.", bundle: .module,
                          comment: "Puzzle coach line. Arg: the bold move.")
        }
        if themes.contains("discoveredAttack") {
            return String(localized: "\(move) uncovers an attack from the piece behind it.", bundle: .module,
                          comment: "Puzzle coach line. Arg: the bold move.")
        }
        if let target = targets.first {
            return goesAfter(move, target.kind, target.square.notation)
        }
        if applied.san.hasSuffix("+") {
            return String(localized: "\(move) with check takes the initiative.", bundle: .module,
                          comment: "Puzzle coach line. Arg: the bold move.")
        }
        return String(localized: "\(move) is the move. The point shows a move later.", bundle: .module,
                      comment: "Puzzle coach line. Arg: the bold move.")
    }

    /// "**Rxd5** takes the queen on [d5]. Nothing was guarding it."
    private static func takesUnguarded(_ move: String, _ kind: Piece.Kind, _ sq: String) -> String {
        switch kind {
        case .pawn: String(localized: "\(move) takes the pawn on [\(sq)]. Nothing was guarding it.", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        case .knight: String(localized: "\(move) takes the knight on [\(sq)]. Nothing was guarding it.", bundle: .module,
                             comment: "Puzzle coach line. Args: the bold move, a square.")
        case .bishop: String(localized: "\(move) takes the bishop on [\(sq)]. Nothing was guarding it.", bundle: .module,
                             comment: "Puzzle coach line. Args: the bold move, a square.")
        case .rook: String(localized: "\(move) takes the rook on [\(sq)]. Nothing was guarding it.", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        case .queen: String(localized: "\(move) takes the queen on [\(sq)]. Nothing was guarding it.", bundle: .module,
                            comment: "Puzzle coach line. Args: the bold move, a square.")
        case .king: String(localized: "\(move) takes the king on [\(sq)]. Nothing was guarding it.", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        }
    }

    /// "**Bxc6** wins the knight on [c6]."
    private static func wins(_ move: String, _ kind: Piece.Kind, _ sq: String) -> String {
        switch kind {
        case .pawn: String(localized: "\(move) wins the pawn on [\(sq)].", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        case .knight: String(localized: "\(move) wins the knight on [\(sq)].", bundle: .module,
                             comment: "Puzzle coach line. Args: the bold move, a square.")
        case .bishop: String(localized: "\(move) wins the bishop on [\(sq)].", bundle: .module,
                             comment: "Puzzle coach line. Args: the bold move, a square.")
        case .rook: String(localized: "\(move) wins the rook on [\(sq)].", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        case .queen: String(localized: "\(move) wins the queen on [\(sq)].", bundle: .module,
                            comment: "Puzzle coach line. Args: the bold move, a square.")
        case .king: String(localized: "\(move) wins the king on [\(sq)].", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        }
    }

    /// "**Qd4** goes after the rook on [a7]."
    private static func goesAfter(_ move: String, _ kind: Piece.Kind, _ sq: String) -> String {
        switch kind {
        case .pawn: String(localized: "\(move) goes after the pawn on [\(sq)].", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        case .knight: String(localized: "\(move) goes after the knight on [\(sq)].", bundle: .module,
                             comment: "Puzzle coach line. Args: the bold move, a square.")
        case .bishop: String(localized: "\(move) goes after the bishop on [\(sq)].", bundle: .module,
                             comment: "Puzzle coach line. Args: the bold move, a square.")
        case .rook: String(localized: "\(move) goes after the rook on [\(sq)].", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        case .queen: String(localized: "\(move) goes after the queen on [\(sq)].", bundle: .module,
                            comment: "Puzzle coach line. Args: the bold move, a square.")
        case .king: String(localized: "\(move) goes after the king on [\(sq)].", bundle: .module,
                           comment: "Puzzle coach line. Args: the bold move, a square.")
        }
    }

    /// Enemy pieces worth a knight or more (and the king) that the moved piece on `square`
    /// attacks after the move, the most valuable first.
    static func attackedTargets(after fen: String, from square: Square, by mover: Piece.Color) -> [Piece] {
        guard let position = Position(fen: fen) else { return [] }
        return position.pieces
            .filter { $0.color != mover && $0.kind != .pawn }
            .filter { Rules.attackers(of: $0.square, by: mover, in: position).contains(square) }
            .sorted { $0.kind.rank > $1.kind.rank }
    }
}

private extension Piece.Kind {
    /// Ordering for "most valuable first".
    var rank: Int {
        switch self {
        case .king: 6
        case .queen: 5
        case .rook: 4
        case .bishop: 3
        case .knight: 2
        case .pawn: 1
        }
    }
}
